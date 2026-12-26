# Release and rollback plan

What a merge to `main` publishes in this repo, in what order, and how to go back.
Reconciled against the workflows and release acceptance process as of 2026-12-25; if this page and a workflow disagree, the workflow wins.

## What publishes, and when

`main` is the release branch. Whenever shipped plugin files change, affected plugin versions must be incremented in every manifest (`node scripts/check-plugin-versions.mjs --strict`) so existing installs update cleanly ([RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md)).

| Surface | Trigger | What users see |
|---|---|---|
| Plugin | Any merge to `main` (with bumped plugin versions for shipped plugin changes) | `/plugin marketplace add gaia-research/gaia-skill-heaven` and both installers read `main`, so the next install or update gets the change. Nothing is pushed to existing installs. |
| Site and installer scripts | A merge touching `packages/site/**`, the four `install*` scripts, `package.json`, `package-lock.json`, or `.github/workflows/pages.yml` (`pages.yml`) | GitHub Pages rebuilds, including the hosted copies of the install scripts. |

This repo publishes nothing to npm or PyPI.

The plugin also reads `gaiaskilltree.com` at run time (including `/graph/arbor/edges.json`, `/graph/arbor/runtime/index.json`, and `/graph/arbor/skill-index.json`, published from `docs/graph/arbor/` in `gaia-skill-tree`), so a `gaia-skill-tree` release can change results here with no merge in this repo. Release `gaia-skill-tree` first, verify its live publication, then merge here.

## Before merging to `main`

1. Increment every plugin whose shipped files changed. `npm run version:set -- core X.Y.Z console X.Y.Z adapters X.Y.Z` changes every copy of those numbers, rebuilds the bundles that carry them and says which plugins still need one. The consoles carry Core's version, so a new Core means new consoles. `npm run version:check` lists the copies, and CI fails when one disagrees. Rebuild the rest from a clean `npm ci` (`build:mcp`, `build:pi-skills`), and verify `node scripts/check-plugin-versions.mjs --strict` and `npm run check:mcp`.
2. CI is green across Linux, Windows, macOS, CodeQL, and harness compatibility checks. The plugin runs the committed bundle in `plugins/skill-heaven/mcp/`, not the TypeScript source.
3. Verify the candidate through install/update flows and obtain independent review.
4. Write down the current `main` commit. That is the version to go back to.
5. Use squash (`gh pr merge <n> --squash --delete-branch`). Both repository settings and the ruleset on `main` reject merge commits.

## After merging

1. If `pages.yml` ran, its deploy is green and the site loads.
2. Verify public `main` is green, run release acceptance (`node scripts/release-acceptance.mjs --release`) and the update flow from the previous version, and publish the reconciled receipt ([RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md)).

## How to go back

| What went wrong | Undo | Fully undone? |
|---|---|---|
| Plugin | `git revert <squash commit>` in a PR to `main`, **raising the plugin version in the same commit** (reusing an old version number leaves Claude Code on its cached copy). New installs and updates get the fix on merge. | Partly: people who already updated must update again |
| Site or hosted installers | The same revert. For a quicker fix, re-run the last good *Deploy site to GitHub Pages* run, then revert. | Yes |
| Skill data from `gaiaskilltree.com` | Roll back in `gaia-skill-tree`; nothing to revert here | Partly: online summons refresh on the next fetch, while offline clients retain a persisted Tree cache until a successful online refresh or cache removal |

To install a known-good commit while a fix is under way, set `SKILL_HEAVEN_REF` to it when running an install script.

If the bad commit changed source under `packages/`, the revert must also restore/rebuild the committed bundles. CI fails if they do not match.

## What cannot be undone

- **Copies already installed.** They keep running the bad version until the person updates.
- **An installer that already ran.** Reverting the script does not undo what it did on someone's machine, so treat `install*` changes as the riskiest ones here.
