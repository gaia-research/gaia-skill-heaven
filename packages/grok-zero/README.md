# grok-zero

> **WORKING PROTOTYPE — actively tested for public use.** Interfaces, flags, and command surfaces may change.

The Grok door to Skill Zero under the Skill Heaven umbrella.

```bash
grok-zero --print                              # off/product-floor default
grok-zero --level native --print               # explicit native
grok-zero --level low --skill /path/to/skill --print
```

The ladder is the primary interface. See
[Core and Quirks](../../docs/CORE-AND-QUIRKS.md#1-the-ladder) for the canonical
rung description and policy status. `--posture` remains available for benchmark
and compatibility use.

Grok 0.2.118 has a verified live exec route. The launcher derives the observed
skill and plugin inventory from `grok inspect --json`, writes exact-path ignores
only inside a disposable session profile, and readmits named skills for curated
mode. Product-floor intentionally retains the observed plugin surface so the
door remains available; it is not the doorless benchmark floor. `--print` shows
the inspect-derived composition without starting Grok. See [PROBE.md](PROBE.md).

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

A plugin installed with `grok plugin install` was not loaded in these sessions on
1.0.116, so there is no `/summon` in them unless you pass the plugin yourself:
`grok-zero -- --plugin-dir <path to plugins/skill-heaven>`. See
[PROBE.md](PROBE.md#status-line-137-2026-12-23).
