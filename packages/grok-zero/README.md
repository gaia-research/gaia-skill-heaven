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

## `/summon` at `zero`

`grok-zero` adds `/summon`, its four sibling commands and the summon server to a `zero` session.
It copies the plugin folder beside the launcher into the session's own `GROK_HOME` and turns it on
there. Your own Grok profile is not touched, and the copy goes when the session ends.

- A copy you installed for Claude Code is not loaded beside it: Grok loads one plugin per name.
- If the project you start in has its own `skill-heaven` plugin, Grok prefers that one. The launcher
  then adds nothing and says so. Whether that plugin runs stays your decision.
- `SKILL_HEAVEN_ZERO_CUTS=all grok-zero` keeps the server, but every summon is refused.
- `floor`, `low`, `med` and `native` do not get the copy.
