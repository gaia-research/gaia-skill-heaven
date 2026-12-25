# Operation Ascension: campaign ledger

Resume instruction: **RESUME OPERATION ASCENSION FROM THE CAMPAIGN LEDGER**.
On resume, re-read remote PR/issue state first; this file is a checkpoint, not the truth.
No secrets, raw logs or transcripts here.

Checkpoint: 2026-12-25 06:40 UTC · `main` = `0522ba8` (release 0.1.14 and its receipt)
The 5-hour limit stopped work 07:35 to 10:56 UTC. Timers now resume this session: a one-off after each expected reset and a backup every 6 hours.

## Phase

All phases are done as far as this account can take them. Phase 1: #330, #307 stay held. Phases 3 to 5 and 7: what is left needs a login, an owner decision or upstream. Phase 6: gated (below).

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

## In flight

| Lane | Issues | Branch / PR | State |
|---|---|---|---|
| Piped output of `skill-zero` | none | #346, `main` merged in | **owner decision**: CodeQL alert on the existing `--endpoint-regex`; not dismissed |

Owner decisions 2026-12-23: GitHub does not enforce green CI on `main` (#312 F2). Still open: #342, #346.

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

## Left open

The campaign is finished; its timers are deleted. To go on, start with an item below that got its decision or login.

- **Owner decisions:** #342 (agy-zero turns permission prompts off), #346 (code-scanning alert on the existing `--endpoint-regex`), #385 (keep or drop the `TREE_URL` pair),
  #377 (Hermes ignores the cut), the private advisories, and the diagram in `docs/LADDER-FLOW.md`, which still names only "hits a capability gap" as the trigger.
- **Logins:** #35 (signed-in checks on Codex, Pi, Grok, Hermes, Antigravity), #210 and #211 (Pi and Codex), #206 and the rest of #137 (Antigravity).
- **Not started:** a status line for Cursor (#137); a background self-update of the launchers (#34), which the campaign was told not to add.
- #393 is another session's PR; #395 in 0.1.10 covers it.
- The branches `tmp/41-windows-check` and `tmp/400-windows-read` are temporary and no longer needed; the owner was asked to delete them.

Do not merge plugin changes to `main` without a version bump.

Do not upgrade zod to 4.6.7 (GHSA-mrhx-c7xc-m3w5): measured three times the memory on the same bad catalog.

Follow-ups: #377 (Hermes ignores the cut; owner decision), #378 (`SKILL_SOURCE` without effect), #379 (blank setting).

New issues: #344 (fixed in #345), #342 (`agy-zero` turns permission prompts off by default; **owner decision**), #343 (doors name commands they do not provide).

**Releasing.** Raise every plugin version whose shipped files changed (template: #365), rebuild with a real `npm ci` (a linked
`node_modules` corrupts bundles), run candidate acceptance, merge, run acceptance `--release` and an update test on `main`, then the receipt PR.

**Older issues, checked.** Waiting on an owner decision: #25, #29 (no acceptance criteria), #26 (RFC), #93 (storage),
#301 (Tree #2563). Waiting on upstream: #120.

## Held

- **#330**: ordered by its author after gaia-skill-tree#2761 (open, founder-gated). #321 already closes #318;
  what remains unique to #330 is the `ARBOR_PUBLICATION_PATH` product change and the release/rollback doc.
- **#307 / #306 / #252**: founder verdict FD-07 is a release hold until gaia-skill-tree#2660 merges.
- **#331**: excluded (website).

## How to test a candidate before merge

`release-acceptance.mjs` installs GitHub `main`. To run it unmodified on an unmerged commit, push the commit to a
local bare repository as `main`, set `url.<local>.insteadOf` for the GitHub URL in a throwaway `GIT_CONFIG_GLOBAL`,
and point `SKILL_HEAVEN_ARCHIVE_URL` at a `git archive` of the same commit. Say "candidate" in the receipt.
