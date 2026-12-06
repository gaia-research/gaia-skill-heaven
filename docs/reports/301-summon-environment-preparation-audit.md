# #301: summon environment preparation audit

**Date:** 2026-11-29 · **Status:** audit + proposal. No behaviour changed and nothing ratified.
**Pinned:** `gaia-skill-heaven@4bcb144` (= `origin/main` at read time).
**Owner map and canonical contract proposal:** Tree [#2563](https://github.com/gaia-research/gaia-skill-tree/issues/2563). Full cross-repo report: `gaia-skill-tree/founder/reports/arbor-dependency-2026-11-29/REPORT.md`. This file is the Heaven-side summary.
**Reuses:** #199 (consent-first activation / Essence), #210 and #211 (discovery boundaries). Tree #2063 and #1712.

The founder directive (2026-11-29) makes Arbor (Tree) the owner of operational dependency data and install planning. Heaven summons skills and prepares environments **from Arbor's contract**. Heaven does not ship its own dependency manifest or a second persistent installer.

## 1. What `/summon` does today (verified)

1. `/summon` calls the bundled MCP `skill-summon` (`plugins/skill-heaven/mcp.json`), with tools `summon` and `campaign`.
2. Ranking runs. The Tree installability projection (`gaia.installability/v1`) can only withhold a skill on an exact verified negative. **Unknown never blocks** (`packages/skill-summon/src/summon/summon.ts:693-700`). The Tree projection is currently 483/483 `unknown/not-observed`.
3. `preview: true` avoids **skill materialization** (`cache/` and `skills/` directories are not created or copied), though on current `main` both preview branches still append query telemetry to the session's `summon-log.jsonl` via `appendSummonLog`.
4. Otherwise:
   - The source is git-cloned into `<session>/cache` (`clone.ts:147`, the only skill-path subprocess).
   - The skill directory is copied into `<tmpdir>/skill-summon-session-XXXX/skills/<id>`, with symlinks refused, realpath confinement and `.git` excluded.
   - `session.json` records sha256, file count and commit.
5. The card returns a path. The agent reads `SKILL.md`; scripts stay inert.
6. Lifecycle: a 4 h TTL (7 d resumable), `close()`, and a background reaper restricted to `skill-summon-session-*` with claim/uid ownership checks.

`materializable` in `packages/core/src/retrieval/installability.ts` means only that the upstream Tree probe verified the `SKILL.md` route and source-identity content hash (`resolvedRevision` / `deliveredContentSha256`) — not every script, asset, or auxiliary file in the skill directory, and **not** that executables, services, or credentials are present.

**Core and Core + Console** (`packages/status/src/install-plan.ts`, `docs/INSTALL-PROFILES.md`) register the Skill Heaven plugin itself into a harness. That is not per-skill environment preparation, and the two must stay separate in name and code.

## 2. Capability verdicts

| Capability | Today | What would be needed |
|---|---|---|
| a. Isolated per-session environment | partial: a session dir with no `bin/`, venv or `node_modules` | a session-root `env/` with pinned caches and redirected HOME (pilot below) |
| b. Provision CLIs, packages or helper scripts | cannot | an Arbor plan plus an approved executor (Tree decision Q3) |
| c. Expose tools without host config change | cannot | return absolute tool paths on the card (pilot-verified for a Bash-tool harness) |
| d. Persist approved tools | partial: session/resume only | only through the Tree executor at an explicitly approved project/user scope |
| e. Detect already-installed dependencies | cannot | Arbor probe definitions run read-only in preflight |
| f. Version conflicts | cannot | Arbor `versionConstraint` and `conflictsWith`; refuse, never silently replace |
| g. Reuse without owning | cannot | owned/borrowed ledger in the receipt |
| h. Roll back failed preparation | partial: failed copy only | remove the session `env/`; persistent rollback is the executor's job |
| i. Remove session-owned resources only | can (session root) | reuse the session-ownership claims for `env/` |
| j. Verify function rather than trust install output | cannot | Arbor functional probes; receipt records probe results |
| k. Native / Essence / blocked receipts | cannot | a run receipt type (Tree proposal §3.3) |

Scopes that exist today are per-invocation (preview) and per-session (skill files). Per-project does not exist. User-global covers only the plugin's own registration.

## 3. Session-only preparation pilot (disposable)

Script and log: `gaia-skill-tree/founder/reports/arbor-dependency-2026-11-29/evidence/pilot/`. Environment: Ubuntu 24.04.5, Python 3.13.18, Node 22.23.5, npm 10.9.9, from a Claude Code 2.1.332 Bash tool. HOME was redirected into a `mktemp` root, and the real HOME was checked for writes afterwards; there were none.

- `pip install graphifyy` into a session venv and `npm install --prefix <session> firecrawl-cli` both succeeded in about 15 s total. The tools were 200–290 MB on disk.
- Both CLIs ran **by absolute path** with no activation and no PATH change (`graphify 0.9.123`, `firecrawl 1.30.0`).
- With default caches, 63 MB leaked into HOME (pip and npm caches, Firecrawl config). With caches pinned into the session root, the Firecrawl CLI still wrote `~/.config/firecrawl-cli/`, ignoring `XDG_CONFIG_HOME`. **Only redirecting HOME for install and invocation confines it**, and doing so also hides the user's existing tool auth. The receipt must say so.
- `firecrawl scrape https://example.com` with no API key succeeded: one outbound request to Firecrawl's hosted service. Upstream declares the key required for the **API-integration** skills, so this is a different surface, not a contradiction. The CLI's keyless cost and egress terms stay `unknown`.
- Removing the session root removed everything.

## 4. Proposed Heaven slices (gated on Tree #2563 decisions)

| Slice | Content | Gate |
|---|---|---|
| H1 | Vendored pure reader for `gaia.arbor-operational/v1` (D6 pattern, parity fixture). The card lists requirements with `not-evaluated` / declared / probed status. Read-only. | Tree T1 (contract ratified) |
| H2 | Four-option consent per plan (session · persistent at a named scope · Essence · decline). Session-scoped preparation using pinned caches and redirected `HOME` (note: observes/confines default caches and config writes in pilot, **not** an enforceable OS sandbox over lifecycle scripts or network egress, which requires a scoped executor / sandbox and explicit approval boundary). Absolute-path exposure. Distinct native / essence-reduced / blocked / declined receipts. | Tree Q3, Q4, Q6–Q8 |
| H3 | Opt-in pilots: Office, Firecrawl, Graphify, a shared-CLI pair, denied consent, repeated summon, GC, injected-metadata refusal; per supported door with pinned versions | H2 |

Invariants that stay in force:

- **#210/#211.** Arming discovery (`/skill-hell`) is never install consent. Authority never comes from the MCP server, a card or skill text.
- **SECURITY.md:48/:52.** Never run a command because a skill says so. Never install silently.
- **P3.** Never mutate shared host state outside an approved executor and scope.

## 5. Tests run

- 11 summon/installer/authority test files: 319/319 passed.
- Full `packages/skill-summon`: 731 passed, 3 failed, 1 skipped. The failures are `campaign-u1` and `hermetic-session-env` ×2, under uid 0 in a sandbox. They were not investigated and are not claimed as defects.

Raw reconnaissance: [`301-evidence/heaven-runtime-recon.md`](301-evidence/heaven-runtime-recon.md). It is agent-generated and was spot-checked by the lead at `summon.ts:693-700` and `clone.ts:147`.
