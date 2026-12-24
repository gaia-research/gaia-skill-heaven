# agy-zero

`agy-zero` is the **Google Antigravity door** to Skill Zero.

It boots `agy` without interfering with your existing login or macOS login keychain, and with `--isolate-home` it adds an on-demand `/summon` for that session.

## Usage

```bash
agy-zero                                          # product-floor (default, uses real HOME)
agy-zero --isolate-home                           # opt-in session HOME isolation (second account)
agy-zero --level native                           # Antigravity untouched
agy-zero --level low --skill /path --isolate-home # curated readmission (requires --isolate-home)
agy-zero --print                                  # print composed launch plan
agy-zero -p "hello"                               # headless prompt
```

## `/summon` at `zero`

`agy-zero --isolate-home` copies the plugin folder beside the launcher into the session's own HOME,
at the place where `agy plugin install` puts it. That adds `/skill-heaven:summon`, its four sibling
commands and the summon server for that session. The flag sets `HOME` and `USERPROFILE`, which
Antigravity reads instead of `HOME` on Windows (seen on 1.6.3). With `SKILL_HEAVEN_ZERO_CUTS=all` the server
refuses every summon. A real session needs a login, so only the plan and `agy plugin list` were
checked (agy 1.5.2, [PROBE.md](PROBE.md)).

Without `--isolate-home` nothing is added, and the launcher says so: Antigravity would read the
plugin only from your own profile or from the project. A Skill Heaven plugin you installed there
still works.

## Permission prompts are off

Every posture except `native` starts Antigravity with `--dangerously-skip-permissions`, so it does
not ask before running commands or editing files, whatever your own setting is. Use
`agy-zero --level native` to keep your prompts. Whether this stays the default is open in
[#342](https://github.com/gaia-research/gaia-skill-heaven/issues/342).

## Postures

- **`floor`** (`--posture floor`): The doorless benchmark floor. Suppresses slash commands and skill expansion (in headless print mode). Runs against real HOME by default (or session HOME with `--isolate-home`).
- **`product-floor`** (`--level zero`): The default doorful floor. Preserves vanilla credentials and macOS login keychain without repeated auth dialogs.
- **`curated`** (`--level low --skill <path> --isolate-home`): Clean room with named skills copied into a temporary session profile. Requires `--isolate-home` to prevent mutating shared state (P3).
- **`native`** (`--level native`): Native Antigravity environment untouched.

