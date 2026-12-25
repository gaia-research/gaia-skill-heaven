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

## Permissions

`agy-zero` does not inject `--dangerously-skip-permissions` on any rung, posture, or route
(interactive or headless `-p`) (#342). Effective permission prompts follow your own Antigravity
configuration rather than being overridden by the launcher.

- In live headless verification on agy 1.6.4 under the default real-`HOME` route with ephemeral
  `toolPermission: "request-review"`, unsandboxed shell commands were denied cleanly via
  `denied_actions` without the bypass flag, and executed when `-- --dangerously-skip-permissions`
  was passed explicitly (see [PROBE.md](PROBE.md#6-preserving-native-permissions-342-2026-12-25)
  for route details and verification limits, including that interactive TUI prompting and
  `--isolate-home` live execution were not driven).

If you explicitly want to bypass permission prompts for a run (for example in an unattended
headless invocation), pass the flag yourself:

```bash
agy-zero -- --dangerously-skip-permissions
agy-zero -p "hello" -- --dangerously-skip-permissions
```

## Postures

- **`floor`** (`--posture floor`): The doorless benchmark floor. Suppresses slash commands and skill expansion (in headless print mode). Runs against real HOME by default (or session HOME with `--isolate-home`).
- **`product-floor`** (`--level zero`): The default doorful floor. Preserves vanilla credentials and macOS login keychain without repeated auth dialogs.
- **`curated`** (`--level low --skill <path> --isolate-home`): Clean room with named skills copied into a temporary session profile. Requires `--isolate-home` to prevent mutating shared state (P3).
- **`native`** (`--level native`): Native Antigravity environment untouched.

