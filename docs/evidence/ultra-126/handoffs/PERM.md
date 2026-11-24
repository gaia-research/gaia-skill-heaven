# PERM handoff: the plugin commands pre-approve the summon tools under both install names

Lane PERM, Claude Team (Claude Sonnet lane). Founder ruling D-068. Branch `fix/ws6-ultra-perm`
from `integration/skill-ultra-126` at 27172a5.

## Files changed

- `plugins/skill-heaven/commands/{summon,skill-heaven,skill-hell,skill-ultra}.md`: the
  `allowed-tools` line only. The command files are hand-written (`render-ladder.mjs` renders
  the ladder text, not the command frontmatter), so there was no generator to change.
- `test/plugin-command.test.ts`: the exact `allowed-tools` assertion now expects both names;
  a new test pins that each command lists both install names for exactly the tools it
  pre-approved and no others (no extra MCP tool, one `Bash(node:*)` grant, no duplicates;
  `skill-zero` stays `Bash(node:*)` only). The `skill-ultra.md` handshake test keeps its
  `mcp__skill-summon__campaign` assertion and gains the marketplace `campaign` name.
- `docs/RELEASE-ACCEPTANCE.md`: the "tool name" finding now states both names and when each
  applies. `docs/CONTROL-PLANE.md` does not list command permissions (it already names both
  summon names for the console's matcher), so it is unchanged. `docs/evidence/**` untouched
  except this handoff.

## allowed-tools, before and after

```
summon.md, skill-heaven.md, skill-hell.md
before: allowed-tools: Bash(node:*), mcp__skill-summon__summon
after:  allowed-tools: Bash(node:*), mcp__skill-summon__summon, mcp__plugin_skill-heaven_skill-summon__summon

skill-ultra.md
before: allowed-tools: Bash(node:*), mcp__skill-summon__summon, mcp__skill-summon__campaign
after:  allowed-tools: Bash(node:*), mcp__skill-summon__summon, mcp__plugin_skill-heaven_skill-summon__summon, mcp__skill-summon__campaign, mcp__plugin_skill-heaven_skill-summon__campaign

skill-zero.md (unchanged)
        allowed-tools: Bash(node:*)
```

## Smoke

Partial; the Haiku `/summon` prompt check was **not run**.

- Why not: the runbook (PROOF-RUNBOOK.md section 3, read-only from the U9 worktree) says a
  fresh `CLAUDE_CONFIG_DIR` starts logged out, that credentials must not be copied from
  `~/.claude`, and that an agent must not do the login. So a Haiku session in the throwaway
  config cannot call a model, and no permission prompt can be observed. No herdr tab was
  opened. The founder or orchestrator can run the check with the login done by a person:
  install as below, start `claude --model haiku` in that config, run `/summon` with a fixed
  query, and note whether a permission prompt appears for
  `mcp__plugin_skill-heaven_skill-summon__summon`.
- What did run (no model, nothing copied): a throwaway `CLAUDE_CONFIG_DIR` under the session
  scratchpad, `claude plugin marketplace add <this worktree>` then
  `claude plugin install skill-heaven@gaia-skill-heaven` (from the branch, as in runbook
  section 2). Install succeeded (version 0.1.3, enabled, scope user). The installed cache
  copies of all five commands carried exactly the "after" lines above. The throwaway dir was
  deleted afterwards. `~/.claude` was not touched.

## Verification

- Typecheck (`npm run typecheck`): clean.
- Builds (`build:mcp`, `build:status`, `build:console`, `build:pi-skills --check`): ran,
  `git status` clean afterwards, so no drift.
- Authority regression and `test/plugin-command.test.ts`: green, no assertion removed.
- Full run, `--maxWorkers=2`, session variable unset: 138 files passed, 1 skipped; 3182 tests
  passed, 1 skipped.
- Full run, `CLAUDE_CODE_SESSION_ID=test-fixed`: 138 files passed, 1 skipped; 3182 tests
  passed, 1 skipped.

## Fan-out

None. No subagents, Pi or agy; no Haiku (smoke not run).

Status: READY FOR REVIEW
