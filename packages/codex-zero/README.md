# codex-zero

> **WORKING PROTOTYPE — actively tested for public use.** Interfaces, flags, and command surfaces may change.

The Codex door to Skill Zero under the Skill Heaven umbrella.

```bash
codex-zero                                      # interactive Codex TUI at the zero rung
codex-zero -- "Reply with OK"                   # headless: trailing args run `codex exec`
codex-zero --print                              # off/product-floor default
codex-zero --level native --print               # explicit native recipe
codex-zero --level low --skill /path/to/skill --print
```

The ladder is the primary interface. See
[Core and Quirks](../../docs/CORE-AND-QUIRKS.md#1-the-ladder) for the canonical
rung description and policy status. `--posture` remains available for benchmark
and compatibility use.

Codex 0.146.0 has a verified live exec route. The launcher creates a
session-scoped `CODEX_HOME`, copies only authentication material, asks the
app-server `skills/list` endpoint for exact discovered paths, and writes exact
path disables into the disposable session. Curated mode readmits only the named
skills. It then spawns the interactive `codex` TUI, or `codex exec` when a
prompt or other trailing arguments are given; no shared Codex state is edited.
`--print` shows this composition without starting Codex. See [PROBE.md](PROBE.md).

## `$skill-heaven:summon` at `zero`

`codex-zero` adds `$skill-heaven:summon`, its four sibling commands and the summon server to a
`zero` session. It copies the plugin folder beside the launcher into the session's own `CODEX_HOME`
and turns it on there. Your own Codex profile is not touched, and the copy goes when the session
ends. The model's skill list stays empty: the five commands run only when you type them.

- Codex asks before the summon tool runs. `codex exec` cannot ask, so it cancels the call. To allow
  this one tool in a headless run, pass
  `-c 'plugins.skill-heaven@gaia-skill-heaven.mcp_servers.skill-summon.default_tools_approval_mode="approve"'`
  after `--`. The launcher does not do this for you.
- `SKILL_HEAVEN_ZERO_CUTS=all codex-zero` keeps the server, but every summon is refused.
- `floor`, `low`, `med` and `native` do not get the copy.
