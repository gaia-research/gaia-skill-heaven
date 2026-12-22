# Release and rollback plan

What a merge to `main` publishes in this repo, in what order, and how to go back.
Written from the workflows as of 2026-12-22; if this page and a workflow disagree, the workflow wins.

## What publishes, and when

There is no version gate here: `main` is the release.

| Surface | Trigger | What users see |
|---|---|---|
| Plugin | Any merge to `main` | `/plugin marketplace add gaia-research/gaia-skill-heaven` and both installers read `main`, so the next install or update gets the change. Nothing is pushed to existing installs. |
| Site and installer scripts | A merge touching `packages/site/`, the four `install*` scripts, `package.json` or `package-lock.json` (`pages.yml`) | GitHub Pages rebuilds, including the hosted copies of the install scripts. |

This repo publishes nothing to npm or PyPI.

The plugin also reads gaiaskilltree.com at run time, so a `gaia-skill-tree` release can change results here with no
merge in this repo. Release `gaia-skill-tree` first, check it, then merge here.

## Before merging to `main`

1. CI is green, including the bundle checks. The plugin runs the committed bundle in `plugins/skill-heaven/mcp/`, not the TypeScript source.
2. Write down the current `main` commit. That is the version to go back to.
3. Use squash. The ruleset on `main` rejects merge commits.

## After merging

1. If `pages.yml` ran, its deploy is green and the site loads.
2. A fresh plugin install works, and one summon returns a skill. [RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md) has the full check.

## How to go back

| What went wrong | Undo | Fully undone? |
|---|---|---|
| Plugin | `git revert <squash commit>` in a PR to `main`. New installs are fixed on merge. | Partly: people who already updated must update again |
| Site or hosted installers | The same revert. For a quicker fix, re-run the last good *Deploy site to GitHub Pages* run, then revert. | Yes |
| Skill data from gaiaskilltree.com | Roll back in `gaia-skill-tree`; nothing to revert here | Yes, once caches expire |

To install a known-good commit while a fix is under way, set `SKILL_HEAVEN_REF` to it when running an install script.

If the bad commit changed source under `packages/`, the revert must also restore the committed bundles. CI fails if they do not match.

## What cannot be undone

- **Copies already installed.** They keep running the bad version until the person updates.
- **An installer that already ran.** Reverting the script does not undo what it did on someone's machine, so treat `install*` changes as the riskiest ones here.
