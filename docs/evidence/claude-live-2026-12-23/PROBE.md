# PROBE: Claude Code 2.1.352 and 2.1.357, signed-in sessions (#322, #326, #123)

**Date:** 2026-12-23 · **Harness:** Claude Code **2.1.357** (npm `latest`) and **2.1.352** (npm `stable`), with
**2.1.318** as the control where it says so · **OS:** Linux x64 · **Source under test:** `main` at `b5db7d7`, except
the rows marked *with this change*.

These were real sessions on a Claude subscription, each with its own fresh `CLAUDE_CONFIG_DIR`. Earlier records
([12-21](../harness-reprobe-2026-12-21/PROBE.md), [12-23](../harness-reprobe-2026-12-23/PROBE.md)) had no login; this
one closes the cells they left open. The evidence is the harness's own events (`system:init`, hook events,
`tool_result`), never the model's account. No raw session log is committed.

## Hooks and the zero cut (#123)

13 of 13 cells pass on **both** 2.1.352 and 2.1.357.

| Cell | Setup | Observed |
|---|---|---|
| S0 / L0 | Core installed; `claude plugin details` | `Hooks (0)`, one MCP server |
| S1 | Core, `zero_cuts=all`, real summon | the server refuses; no Skill Heaven hook event |
| S1p | same, `preview: true` | refused |
| S2 | Core, `zero_cuts=temporary` | skill materialized |
| S6 / S6b | `claude-zero` launcher, cut on / unset | refused, no hook event / materialized |
| L1 | Core + Console, `session_context=on` | one hook, one context line |
| L1 resumed | the same session, `--resume` | the line is not added again; no campaign digest |
| L2 | reinstall | still one |
| L3 / L3b | option off / never set | nothing emitted |
| L4 | console disabled with the option still on | no hook event |
| L5 | console uninstalled | no hook event and no console hook left in the config |

Interactive terminal, 2.1.357, Core only: `/hooks` reads "no hooks yet"; `/skills` lists the five Skill Heaven
commands, all labelled user-only (a label only: until #341 the model could still run them); `/skill-heaven:summon …` made one `tools/call` and reported a below-floor no-match without
loading anything.

Interactive terminal, 2.1.357, Core + Console with `session_context=on`, *with this change*: `/hooks` lists the two
console hooks (`startup|clear`, `resume|compact`) and nothing from Core; startup added one context line; `/heaven`
opened the pane and the status entry (Claude Code itself draws a `⚠ skill-heaven-console:` prefix; the console sends
plain text); a live `/compact` added no hook context, as there was no campaign.

Added later the same day, on the released 0.1.4 and Console 0.1.3 installed from public `main` (`56c0cac`), 2.1.357, signed
in, headless: with a planned campaign waiting for approval, `/compact` and `--resume` each brought its status note back.
Without a campaign both added nothing.

**Not run:** the same with an approved, running campaign. Only a person can approve one; tests cover that note.

## Listing and built-in plugins (#322, #326)

Product-floor flags (`--setting-sources ''`, `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`, `--plugin-dir`), 2.1.357:

| Session settings | `init` skills | Built-in plugins |
|---|---|---|
| none | `doctor`, `plugin-authoring` | 6, `cc-plugin-plugin-authoring` among them |
| `{"enabledPlugins":{"cc-plugin-plugin-authoring@builtin":false}}` | `doctor` | the other 5 |

`claude-zero` now sends the second for `product-floor` and `curated`, and never for `native`. `doctor` stays: it is in
`system:init` but not in the request the model gets ([12-23 record](../harness-reprobe-2026-12-23/PROBE.md)).

`packages/claude-zero-bench` pins its own harness build and its own built-in list, which stays at 2.1.335. This record
does not move it.

## Skills from MCP servers (#326)

The bundled server advertises `io.modelcontextprotocol/skills`, so a recording proxy sat between Claude Code 2.1.357
and that server.

| Session | Requests Claude Code made | `skills/list` |
|---|---|---|
| headless `-p` | `initialize`, `tools/list`, `resources/list` | never called |
| interactive | the same, then `tools/call` for the summon | never called |

Asked directly, the server's `skills/list` returned 0 entries, before and after a summon. So nothing from this server
enters the listing.

This does **not** show what an account with MCP skills switched on would do. The vendor documents them as unsupported
in `-p` and on by default for Team and Enterprise only from 2027-01-21
([docs](https://code.claude.com/docs/en/mcp)). Re-run the interactive row after that date. An ambient MCP server is not
a route in either way: the door passes `--strict-mcp-config` with one server.

## Strict validation and the mod's tests

| | 2.1.318 | 2.1.352 | 2.1.357 |
|---|---|---|---|
| `validate --strict`, core | pass | pass | pass |
| `validate --strict`, console, before | pass | **fail**, 100 type warnings | **fail**, 100 type warnings |
| `validate --strict`, console, *with this change* | pass | pass | pass |
| `plugin test`, console, before | **46 of 47** | **46 of 47** | **46 of 47** |
| `plugin test`, console, *with this change* | 47 of 47 | 47 of 47 | 47 of 47 |

Newer versions type-check the mod from its own folder. `status-model.d.mts` re-exported types from `packages/status`,
which an installed plugin does not have, so 65 warnings were in shipped modules and 35 in the test file. The
declarations are now generated into one self-contained file. The failing test expected the word "provisioned" with no
campaign reported; that wording has been kept for a reported controller since the campaign work, and no CI job ran
these tests. The compat workflow now runs both commands.

## Release acceptance

`scripts/release-acceptance.mjs` with live sessions on 2.1.357: 78 of 78 on public `main` at `b5db7d7`, and 80 of 80
*with this change* (two new checks), served from a local copy of the unmerged commit.
