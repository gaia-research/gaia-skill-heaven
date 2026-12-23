# Operation Ascension: campaign ledger

Resume instruction: **RESUME OPERATION ASCENSION FROM THE CAMPAIGN LEDGER**.
On resume, re-read remote PR/issue state first; this file is a checkpoint, not the truth.
No secrets, raw logs or transcripts here.

Checkpoint: 2026-12-23 07:00 UTC · `main` = `b5db7d7`

## Phase

1 (PR backlog): done except the held items below. 2, 3 and 4: in progress.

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

Verification of the set: all seven were stacked and tested as one tree before merging, and `main` equals that
tree byte for byte. Non-root Linux: 2331 passed, 2 failed (the known zombie-reaping pair, same on old `main`).
`release-acceptance.mjs` **78/78 with live sessions** on Claude Code 2.1.357, once against the unmerged
candidate and once against public `main` after the merge.

Rollback for any of them: revert its squash commit. Last commit before the campaign: `636c67c`.

## In flight

| Lane | Issues | Branch | Next |
|---|---|---|---|
| Native Windows/macOS | #41 | `feat/ascension-platforms-41` | worker running |
| Install lifecycle, hermes route | #34 #35 #206 | `feat/ascension-install-acceptance` | worker running |
| Dev-dependency advisories, reaping and root-only test failures | none | `fix/ascension-dev-deps` | worker running |
| Door contract cells | #33 | `feat/ascension-door-contract-33` | worker running |
| Claude Code live cells, pin, residual plugin, Console strict warnings | #322 #326 #123 | `feat/ascension-claude-live-322` | root |
| MCP gate proof, old-issue reconciliation | #40, #25 #29 #26 #312 #301 #137 #120 #93 | read-only | worker running |

## Held

- **#330**: ordered by its author after gaia-skill-tree#2761 (open, founder-gated). #321 already closes #318;
  what remains unique to #330 is the `ARBOR_PUBLICATION_PATH` product change and the release/rollback doc.
- **#307 / #306 / #252**: founder verdict FD-07 is a release hold until gaia-skill-tree#2660 merges.
- **#331**: excluded (website).

## How to test a candidate before merge

`release-acceptance.mjs` installs GitHub `main`. To run it unmodified on an unmerged commit, push the commit to a
local bare repository as `main`, set `url.<local>.insteadOf` for the GitHub URL in a throwaway `GIT_CONFIG_GLOBAL`,
and point `SKILL_HEAVEN_ARCHIVE_URL` at a `git archive` of the same commit. Say "candidate" in the receipt.
