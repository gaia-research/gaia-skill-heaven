# codex-zero

> **WORKING PROTOTYPE — actively tested for public use.** Interfaces, flags, and command surfaces may change.

The Codex door to Skill Zero under the Skill Heaven umbrella.

```bash
codex-zero                                      # interactive Codex TUI at the zero rung
codex-zero -- "Reply with OK"                   # headless: trailing args run `codex exec`
codex-zero --print                              # zero/product-floor default
codex-zero --level native --print               # explicit native recipe
codex-zero --level low --skill /path/to/skill --print
```

The ladder is the primary interface. See
[Core and Quirks](../../docs/CORE-AND-QUIRKS.md#1-the-ladder) for the canonical
rung description and policy status. `--posture` remains available for benchmark
and compatibility use.

Codex has a live exec route, checked in a live session. The launcher creates a
session-scoped `CODEX_HOME`, copies only authentication material, asks the
app-server `skills/list` endpoint for exact discovered paths, and writes exact
path disables into the disposable session. Curated mode readmits only the named
skills. It then spawns the interactive `codex` TUI, or `codex exec` when a
prompt or other trailing arguments are given; no shared Codex state is edited.
`--print` shows this composition without starting Codex. See [PROBE.md](PROBE.md).

Codex usually answers in under a second, and the session starts then. A first start can be slow, so
the launcher waits up to 60 seconds and says so after 5. If there is no answer by then, or Codex ends
or reports an error, it prints why and starts no session.

## `$skill-heaven:summon` at `zero`

`codex-zero` adds `$skill-heaven:summon`, its four sibling commands and the summon server to a
`zero` session. It copies the plugin folder beside the launcher into the session's own `CODEX_HOME`
and turns it on there. Your own Codex profile is not touched, and the copy goes when the session
ends. The model's skill list stays empty: the five commands run only when you type them.

- Codex asks before the summon tool runs. "Always allow" lasts until the session ends.
- **No summon in `codex exec`** (a launch with a prompt or other arguments). It cannot ask, so it
  cancels the call. Codex has a setting that allows one tool of one plugin, but it needs the
  plugin's full name, and that is random here (next point). Only Codex's flag that turns off all
  its prompts and its sandbox lets the call through; do not use it just for this. Use the
  interactive session.
- The copy's marketplace name is new and random in each session. With a fixed name, a project that
  you trust could replace the copy with a plugin of its own.
- If a project you trust defines `[mcp_servers.skill-summon]` in its `.codex/config.toml`, that server
  takes the place of our summon tool.
- `SKILL_HEAVEN_ZERO_CUTS=all codex-zero` keeps the server, but every summon is refused.
- `floor`, `low`, `med` and `native` do not get the copy.
