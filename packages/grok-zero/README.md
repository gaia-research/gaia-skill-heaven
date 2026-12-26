# grok-zero

> **WORKING PROTOTYPE — actively tested for public use.** Interfaces, flags, and command surfaces may change.

The Grok door to Skill Zero under the Skill Heaven umbrella.

```bash
grok-zero --print                              # zero/product-floor default
grok-zero --level native --print               # explicit native
grok-zero --level low --skill /path/to/skill --print
```

The ladder is the primary interface. See
[Core and Quirks](../../docs/CORE-AND-QUIRKS.md#1-the-ladder) for the canonical
rung description and policy status. `--posture` remains available for benchmark
and compatibility use.

Grok has a live exec route, checked in a live session. The launcher derives the observed
skill and plugin inventory from `grok inspect --json`, writes exact-path ignores
only inside a disposable session profile, and readmits named skills for curated
mode. Product-floor intentionally retains the observed plugin surface so the
door remains available; it is not the doorless benchmark floor. `--print` shows
the inspect-derived composition without starting Grok. See [PROBE.md](PROBE.md).

## `/summon` at `zero`

`grok-zero` adds `/summon`, its four sibling commands and the summon server to a `zero` session.
It copies the plugin folder beside the launcher into the session's own `GROK_HOME` and turns it on
there. Your own Grok profile is not touched, and the copy goes when the session ends.

- Grok asks before the summon tool runs. A headless run (`-p`) cannot ask, so the summon does not run
  unless you allow that one tool: `grok-zero -- --allow 'MCPTool(skill-summon__summon)' -p "/summon …"`.
  Grok matches the rule by name, so it also allows a project's own server with that name. The
  launcher does not add the rule for you.
- A copy you installed for Claude Code is not loaded beside it: Grok loads one plugin per name.
- If the project you start in has its own `skill-heaven` plugin, Grok prefers that one. The launcher
  then adds nothing and says so. Whether that plugin runs stays your decision.
- `SKILL_HEAVEN_ZERO_CUTS=all grok-zero` keeps the server, but every summon is refused.
- `floor`, `low`, `med` and `native` do not get the copy.

## Status line

A `product-floor` or `curated` session shows the same line as `claude-zero`, under
Grok's prompt, from the first message on:

```text
◇ entropy ‹‹ [ZERO] ›› · 0 skills · 1% ctx
◇ entropy ‹‹ [ZERO] ›› · 1 skill · 1% ctx        after a summon
```

- `SKILL_HEAVEN_STATUS=off|compact|full` works as on `claude-zero`. `off` sets no
  status line at all.
- `? skills` means the count could not be read. It is never shown as `0`.
- The line reads Grok's record of the session about 2.5 times a second during a turn, which takes 0.08 s
  when it is small and up to about 0.3 s near 32 MB; above 32 MB it shows `? skills`.
- On Windows the line is also refreshed every 5 seconds while Grok waits for you. Without that it
  sometimes still said `0 skills` after a summon, until your next message. Each refresh starts a
  small program that reads the session's record again.
- On Windows the line is not shown if the path of your temporary folder contains a variable name
  between percent signs, such as `%PATH%`. Grok then says `[status line: exit 1]`.
- There is no standing-dose figure: that has not been measured for Grok.
- `floor` has no row, because it is the bare benchmark arm. `native` is your own
  Grok, with your own status line if you have one.
- The setting is written only to the session's throwaway config. Your
  `~/.grok/config.toml` is not read or changed, so a status line you set there
  does not show in a `product-floor` or `curated` session.
- If your organization allows only managed hooks, Grok does not run the script and
  shows its own message in the row. `SKILL_HEAVEN_STATUS=off` removes it.

A plugin installed with `grok plugin install` was not loaded in these live sessions. At
`zero` the launcher's own copy gives `/summon`; at `low` there is none unless you pass the plugin
yourself: `grok-zero --level low --skill <path> -- --plugin-dir <path to plugins/skill-heaven>`. See
[PROBE.md](PROBE.md#status-line-137-2026-12-23).
