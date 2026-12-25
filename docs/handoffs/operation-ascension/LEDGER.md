# Operation Ascension: campaign ledger

Status: **COMPLETE** (Operation Ascension — Final Mile closed out; no active timers or pending automation).
For current repository truth, always check GitHub `main`, open PRs, and open issues; this ledger is the final closeout record.
No secrets, raw logs or transcripts here.

Final checkpoint: 2026-12-25 · `main` = `26f47f66` (Release `0.1.16` and `0.1.15`/`0.1.16` receipts merged).

## Phase

All founder-approved engineering work in Operation Ascension and the Final Mile is merged, released, and verified. Only genuine external blockers remain (separate founder/upstream FD-07 hold on Arbor, owner-held private security advisories, unavailable signed-in harness sessions, and deferred roadmap/RFC items).

## Merged

| PR | Squash | Issue | Evidence |
|---|---|---|---|
| #328 | `cf9e6aa` | #327 | real codex 0.166.0 and 0.179.0, 3 runs each, exit 0; failing pin still exits 1, also with a forced cleanup failure |
| #319 | `a51e57e` | none | lock integrity equals the registry's |
| #333 | `6a109b6` | none | lock integrity equals the registry's |
| #316 | `157834d` | #310 | marketplace snapshot from a real pre-Console commit: exact error, then update + install succeed (Claude Code 2.1.357) |
| #321 | `32a7ea7` | #318 | phase 4 on the installed snapshot |
| #323 | `51f7e11` | none | pi 1.10.0, codex 0.179.0, grok 1.0.116 re-checked from npm |
| #332 | `b5db7d7` | #326 (part) | structural evidence only |
| #337 | `acad275` | #322 #326 #123 | independent review; candidate acceptance 80/80 live on 2.1.357; #123 cells 13/13 on 2.1.352 and 2.1.357; Console strict validation and mod tests pass on 2.1.318, 2.1.352, 2.1.357 |
| #336 | `f0f4b9a` | none | independent review found a data-loss case (shared outer `/proc`), fixed and re-run; full suite passes as root and non-root |
| #341 | `5f5d249` | #211 (part) | the model could run `/skill-hell` itself; now refused on 2.1.318, 2.1.352, 2.1.357, typed use works; independent review; live acceptance 80/80 |
| #340 | `856bbec` | #210 #211 (part) | three review rounds; armed discovery on 2.1.357 after #341: 5 of 5, plus one unexplained reviewer miss; same with the #341 key removed |
| #338 | `f5cbdbf` | #33, #137 (part) | three review rounds; contract 126/126 on six doors; live 2.1.357 statusline `? skills` to `1 skill` after a named summon; session dir gone after the terminal closed |
| #339 | `1d73d31` | #34, #35, #206 (part) | three review rounds; 26 failure points of the old installer each finished and uninstalled on Claude 2.1.357 and Codex 0.179.0; public script checked after merge |
| #335 | `7d750cf` | #41 (part) | native macOS 2471 passed, Windows 2214 passed at `92d3ed3`. **Merged without a joint Windows run with #339, which turned `main` red on Windows; fixed by #348** |
| #348 | `36ea3d7` | #41, #34 (part) | Windows 2249 and macOS 2515 passed at `6134142`; `main` green on Windows again |
| #347 | `56c0cac` | **release 0.1.4** | merged on the owner's go-ahead with macOS still queued; macOS then passed on the same files (2523). On `main`: acceptance `--release` 81/81, 0.1.3 to 0.1.4 update from public `main` |
| #345 | `d819534` | #344 | all 21 checks at `8684a4d`; checked again from a public clone. Closed #33 as well (#338's cells met its criteria) |
| #349 | `c457b89` | #322, #326, #123, #312 | 0.1.4 receipt, Claude Code pin 2.1.357; all 21 checks at `b486db0` |
| #351 | `38509f1` | #350 | reviewed; all 21 checks at `fbbeacf` |
| #354 | `48f9cd7` | release 0.1.5 | reviewed; all 21 checks at `1ca44dc`; public `main` acceptance 81/81 live; 0.1.4 updates to 0.1.5 |
| #353 | `3dc13d3` | #352 | reviewed; all 21 checks at `ee57771`; from a public clone, stopping only the launcher ends the harness and removes the session folder |
| #355 | `1590195` | release 0.1.5 | receipt; four wording rounds; all 21 checks at `d56f53b` |
| #359 | `d7f0cbc` | #35 (part) | reviewed; first run on `main`: Claude Code stable 2.1.352 and next 2.1.357, codex 0.181.0-alpha.10, grok 1.0.119, pi 1.11.0 all passed |
| #361 | `3c8cefe` | #211 (part) | counts and wording confirmed from the raw streams by a second agent; all 21 checks at `1959374` |
| #356 | `b59b2b3` | #343, #363 | four reviews; all 21 checks at `60971ea`; from a public clone, real Pi 1.10.0 sends the full command text with skills off |
| #358 | `1580377` | #357, #360 | reviewed; 24 checks at `f7a5725`; from public `main`, Codex 0.179.0 attaches both skills after a real install, Claude Code 2.1.357 prints prefixed names |
| #364 | `2d8811a` | none | test time limits only; reviewed; 24 checks at `04a5e6e` |
| #362 | `194a6fa` | #35 (part) | reviewed; merged with macOS queued on files that had already passed there, and it then passed; shown live on 2.1.357 and 2.1.352 from public `main` |
| #367 | `a31c3bc` | #366, #368 | three review rounds; 20 checks at `303cf20`; from public `main`, real Grok 1.0.116 and 1.0.119 and Hermes 1.0.8 send the commands to a stand-in model |
| #365 | `a1cc0c6` | **release 0.1.6** | reviewed; 20 checks at `e6a452b` (same files); public `main` 81/81 live, all 21 checks; 0.1.5 updates to 0.1.6 |
| #369 | `ba9a099` | 0.1.6 receipt | reviewed; 24 checks |
| #370 | `016d97e` | #41, #35 (part) | reviewed; real Pi, Codex and Grok on Linux, Windows and macOS with a stand-in model; the macOS job passed on `14900f2` and `0d06566`, cancelled on the final head |
| #380 | `d31e1dd` | launcher security fix | reviewed four times; 26 checks; public `install.sh` from `main` in an empty home, all six launchers and the status line load only their own code; installed launchers need the installer again |
| #372 | `f6339ec` | #371 | reviewed; 26 checks at `c6aa2a0` |
| #376 | `ea4caf8` | #374 | reviewed; its files passed all 26 checks at `b666180`; `main` then equalled the tested files |
| #373 | `8d4d066` | #137 (part) | reviewed; 26 checks at `b666180`; `packages/grok-zero` after that tested in #381; no status line on Windows yet (#41) |
| #381 | `ac478de` | **release 0.1.7** | reviewed; 26 checks at `58e1990` (same files); public `main` 81/81 live; 0.1.6 updates to 0.1.7; real Pi, Codex, Grok with a stand-in model |

Verification of the first seven: they were stacked and tested as one tree before merging, and `main` equals that
tree byte for byte. Non-root Linux: 2331 passed, 2 failed (the known zombie-reaping pair, same on old `main`).
`release-acceptance.mjs` **78/78 with live sessions** on Claude Code 2.1.357, once against the unmerged
candidate and once against public `main` after the merge.

Rollback for any of them: revert its squash commit. Last commit before the campaign: `636c67c`.

## Closed issues

#327, #310, #318 (merged fixes) and #40 (evidence), each with a receipt comment.

## Earlier Ascension milestones (0.1.8–0.1.14)

Owner decisions 2026-12-23: GitHub does not enforce green CI on `main` (#312 F2). (Subsequent owner decisions resolved #342, #346, #377, #385, #330, #423, and `docs/LADDER-FLOW.md` in the Final Mile below.)

#123, #350: closed with receipts.

#343, #363, #357, #360, #366, #368: closed with receipts.

Website, not ours to change: the Start page gives Hermes and Codex users a bare `/summon` until they pick a harness.

#371, #374: closed by their merges.

**0.1.9 is released** (#392, `3a6ce4e`): #383 with #382, and #390. Acceptance on public `main` 82/82, update from 0.1.8 checked,
real Pi, Codex and Grok pass. #375, #378, #379, #389 closed with receipts. #394: its receipt, merged.
0.1.8 (#387) and 0.1.9 (#390) are security fixes for Windows. The owner has the private advisory texts.
#331 (website) was merged to `main` outside this campaign.

**#386 is merged** (`feefbb1`, launchers only, no version bump); installed launchers checked, 18 of 18. **#41 is closed** with a receipt.

**0.1.10 is released** (#405, `d390353`): #395, #397, #401, #402, #403, #404 and four commits from the reviews. Acceptance on public `main` 82/82,
update from 0.1.9 checked, installed launchers 18/18, `main` 25/25. #391, #396, #398, #399, #400 closed with receipts. #406: its receipt, merged.
It is also a security fix; the owner has the private report. Measured for #210: sizeable tasks (first and later) 1 of 10 before, 10 of 10 after;
held-out later tasks 9 of 9, small ones 0 of 9.

**0.1.11 is released** (#408, `aeffcfa`, contains #407): several first summons at once. Eight real skills at once: 0.1.10 failed 21 of 24, 0.1.11 0 of 24.
Acceptance on public `main` 82/82, update from 0.1.10 checked, installed launchers 18/18. #411: its receipt, merged.

**0.1.12 is released** (#413, `6780fd7`, contains #410): a failed session start is tried again (#409); the `skill-summon` commands use the named session (#412)
and keep every record. Acceptance on public `main` 82/82, update from 0.1.11 checked, installed launchers 18/18. #409 and #412 closed with receipts.
#415: its receipt, merged. #417 (steadier codex-zero test on Windows) merged.

**0.1.13 is released** (#418, `9ed3df5`, contains #416): summons work again after the session folder is gone, a lost campaign is told, Pi deletes only its own
session folders. Acceptance on public `main` 82/82, update from 0.1.12 checked, installed launchers 18/18. #414 closed with a receipt. #420: its receipt, merged.

**0.1.14 is released** (#421, `012593f`): the reason of a failed summon reaches clients on the official MCP SDK (#419), and Grok and Antigravity do not take over an
ended Claude Code session. Acceptance on public `main` 82/82, update from 0.1.13 checked, installed launchers 18/18, CI on the candidate 26/26. #419 closed with a
receipt. `main` 25/25. #422: its receipt, merged. Antigravity was not tried for real.

## Final Mile closeout (2026-12-25, `0522ba8` → `26f47f66`)

All founder-approved Final Mile items were implemented, independently reviewed via `pi-reviewer` (Terra High), verified on CI and local checks, and squash-merged to `main`:

| PR | Squash | Issue(s) | Evidence |
|---|---|---|---|
| #423 | `6b6fd638` | none | `CLAUDE.md` merge-verb correction verified against live repo settings (`merge: false, squash: true, rebase: true`); Terra High clean; promoted from draft and squash-merged |
| #346 | `150157d5` | none | Large piped stdout drain/EPIPE fix (`141` on EPIPE, `1` on write error) + zero-dependency linear-time Thompson NFA regex engine (`packages/core/src/safe-regex.ts`) replacing `new RegExp(endpointRegex)` in `cli.ts` and `record.ts`; Terra High clean (3 rounds); 26/26 CI; GitHub CodeQL alert `#4` transitioned to `fixed` and alert `#64` eliminated without dismissal |
| #425 | `f712d3bd` | #424 (closed) | Replaced blocking sync `rmSync` retry loop in `test/platform-door-launch.test.ts` `afterAll` with async `fs/promises` `rm` deadline loop + 60s hook timeout + clean codex stub stdin close; Terra High clean (2 rounds); 26/26 CI (Windows, macOS, Linux green) |
| #427 | `644b6ab2` | none | Updated `docs/LADDER-FLOW.md` trigger diagram and band descriptions to shipped skill-first behavior preserving ratified N13 doctrine; Terra High clean (2 rounds); `main` 4/4 workflows green at `644b6ab2` |
| #426 | `8ab0f937` | #342 (closed) | Removed automatic `--dangerously-skip-permissions` injection from `compileAgy` across interactive and headless routes; explicit user opt-in only; Terra High clean (2 rounds); 26/26 CI; **authenticated live Antigravity `1.6.4`** A/B verified on Linux/Termux (`Gemini Helium (Low)`, `--settings '{"toolPermission":"request-review"}'`, `--no-server`): default denied unsandboxed bash, explicit `-- --dangerously-skip-permissions` entered `always-proceed` (`--isolate-home` headless failed auth on Termux and is documented honestly) |
| #330 | `51d51a0b` | **release 0.1.15** | Holiday integration reconciled after `gaia-research/gaia-skill-tree#2761` merged; live `https://gaiaskilltree.com/graph/arbor/{edges.json,runtime/index.json,skill-index.json}` verified; preserved `#391` `settingPassed(env)` guard on `ARBOR_PUBLICATION_PATH`, `standInFolder` disclosure, and `#400` Windows confined-file behavior; added `docs/RELEASE-AND-ROLLBACK.md` and pinned publication tests; Terra High clean; local `0.1.14 → 0.1.15` upgrade, Core → Full (`pi`), MCP stdio summon + zero-cut, and uninstall passed; public `main` @ `51d51a0b` 4/4 workflows green |
| #428 | `389a1e69` | **release 0.1.16**, #377 (closed), #385 (closed) | `#377`: narrow exact-match `SKILL_HEAVEN_ZERO_CUTS_SETTING: "${SKILL_HEAVEN_ZERO_CUTS}"` allowlist in portable `mcp.json` (`check-mcp-config.mjs`, portable flavor only) + Pi adapter clearing it after `...env`; `#385`: retained legacy `TREE_URL` + `TREE_NAMED_URL` with strict `http(s)` validation, canonical `parsed.href`, credential/query redaction, pre-redaction equality comparison, deferred `GAIASKILLTREE_BASE_URL` validation (preserved on explicit default Tree), and documented precedence/partial-pair rules; Terra High clean across full review + follow-ups; 26/26 CI on candidate `c6ef3ad5`; public `main` @ `389a1e69` 4/4 workflows green; public `0.1.14 → 0.1.15 → 0.1.16` upgrade chain, installed MCP parity (`44e08100…`) + stdio + Hermes zero-cut + legacy scrubbing, public `install.sh` launchers, and real Pi `1.10.0` `compat-check` (38/38, stand-in model) all passed |
| #429 | `26f47f66` | 0.1.15 & 0.1.16 receipts | Reconciled receipts in `docs/RELEASE-ACCEPTANCE.md` clearly distinguishing authenticated live `agy 1.6.4`, local real `pi 1.10.0` stand-in, credential-free GitHub Actions CI, and unrun live Claude Code Phase 5 on Termux (`packages/site/src/release.ts` retains `0.1.14` 82/82 live Claude Code receipt); Terra High clean (2 rounds) |

**Cleanup completed in Final Mile:**
- `#393` verified completely superseded by `0.1.10` (`#405`, `d390353`) and closed.
- Deleted temporary remote branches `tmp/41-windows-check` and `tmp/400-windows-read` after two-dot diff verification against `origin/main` confirmed zero unique needed work.

## Remaining external blockers

Only genuine external blockers remain outside this campaign's authority or environment:

- **FD-07 Arbor release hold (#307 / #306 / #252):** remains held pending separate founder decision and upstream `gaia-research/gaia-skill-tree#2660`.
- **Private security advisories:** owner holds the reviewed private advisory texts for `0.1.8` (`#387`), `0.1.9` (`#390`), and `0.1.10` (`#405`); not present in this workspace and not exposed publicly.
- **Unavailable logins / host binaries:**
  - Live signed-in Claude Code Phase 5 (`scripts/release-acceptance.mjs`) on `0.1.15`/`0.1.16` requires a working signed-in `claude` binary (unavailable on Termux Android; `packages/site/src/release.ts` intentionally retains the `0.1.14` 82/82 live Claude Code receipt).
  - Signed-in matrix checks on Codex, Pi, Grok, Hermes (`#35`, `#210`, `#211`), Antigravity `--isolate-home` / full plugin session (`#35`, `#206`, `#137`), and signed-in Windows/macOS runs require credentials/hosts unavailable in this environment.
- **Explicitly excluded / deferred items:**
  - Website & Lucy design work (e.g. Start page bare `/summon` before harness selection; `#331` was merged outside this campaign).
  - Automatic background launcher self-updates (`#34` — explicitly excluded).
  - Cursor status line (`#137` — not started).
  - Older backlog items awaiting separate product/RFC/upstream decisions: `#25`, `#26`, `#29`, `#93`, `#120`, `#301` (Tree `#2563`).

## Standing operational notes

- Do not merge plugin changes to `main` without a version bump (`node scripts/check-plugin-versions.mjs --strict`).
- Do not upgrade `zod` to `4.6.7` (GHSA-mrhx-c7xc-m3w5): measured three times the memory on the same bad catalog.
- **Releasing:** Raise every plugin version whose shipped files changed, rebuild all bundles from a clean `npm ci`, verify candidate install/update and tests, obtain independent review, squash-merge (`gh pr merge <n> --squash --delete-branch`), verify public `main`, and publish reconciled receipts.

## How to test a candidate before merge

`release-acceptance.mjs` installs GitHub `main`. To run it unmodified on an unmerged commit, push the commit to a
local bare repository as `main`, set `url.<local>.insteadOf` for the GitHub URL in a throwaway `GIT_CONFIG_GLOBAL`,
and point `SKILL_HEAVEN_ARCHIVE_URL` at a `git archive` of the same commit. Say "candidate" in the receipt.
