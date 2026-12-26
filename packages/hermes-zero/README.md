# hermes-zero

> **WORKING PROTOTYPE — actively tested for public use.** Interfaces, flags, and command surfaces may change.

The Hermes door to Skill Zero under the Skill Heaven umbrella.

```bash
hermes-zero                                  # zero/product-floor (default)
hermes-zero --level native                   # Hermes untouched
hermes-zero --level low --skill /path/to/skill
hermes-zero --print
```

The ladder is the primary interface. See
[Core and Quirks](../../docs/CORE-AND-QUIRKS.md#1-the-ladder) for the canonical
rung description and policy status. `--posture` remains available for benchmark
and compatibility use.

Hermes has live routes, checked in a live session: `zero` omits the skills toolset; low uses a
session-scoped `HERMES_HOME`, copied auth, and only the selected skills. All writes stay in the
disposable session directory (P3). See [PROBE.md](PROBE.md).

## No `/summon` at `zero`

Hermes has no way to load a plugin for one session, so `hermes-zero` cannot add `/summon`, and
says so when it starts. `zero` also passes `--ignore-user-config`, which turns off the plugins you
installed. To summon in Hermes, install the Skill Heaven plugin
([how](../../docs/AGENT-PLUGIN.md)) and start `hermes` itself or `hermes-zero --level native`, then
type `/skill-heaven:summon <what you need>`.
