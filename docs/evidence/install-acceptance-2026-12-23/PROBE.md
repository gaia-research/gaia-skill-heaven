# Installed-product lifecycle, credential-free (#34, #35, #206)

Probed 2026-12-23, Linux x64, Node 22.24.0, as an unprivileged user with one disposable `HOME`
per harness and per scenario. No login, no model call, no credential read. Rerun with
[`lifecycle.py`](lifecycle.py) (its docstring has the arguments).

| Input | Value |
|---|---|
| Public routes | `…github.io/gaia-skill-heaven/install-agent-plugin.sh` and `install.sh`, byte-identical to the checkout |
| Old / new | `f0b2084` / `b5db7d7`, both manifest version `0.1.3`; `skill-summon.mjs` sha256 `e43566de…` / `46d41a89…` |
| Source selection | `SKILL_HEAVEN_ARCHIVE_URL=file://…` (`git archive` of each commit); for `install.sh`'s Claude plugin, git `url.insteadOf` to a local bare repo |
| Harnesses | claude 2.1.357, pi 1.10.0, codex 0.179.0, grok 1.0.116, hermes 1.0.8, agy 1.5.2 (agy 1.6.3 for #206) |

## Evidence classes

- **structural**: the host's own plugin manager, the host's cache bytes, or the installed server
  answering the MCP protocol. Registration is not runtime acceptance.
- **dry-run**: an installed launcher's `--print`.
- **session**: a signed-in model session. **Every session cell is `blocked: no credential`** for
  pi, codex, grok, hermes and agy. Claude's signed-in lane is outside this record.

## Lifecycle matrix (installer route)

Each cell: `sh install-agent-plugin.sh --harness <h> --profile <core|full> --quiet --register`,
then the hash of the bytes the host loads from. All exits 0 unless stated.

| Step (structural) | claude | pi | codex | grok | hermes | agy |
|---|---|---|---|---|---|---|
| Core fresh | pass | pass | pass | pass | pass | pass |
| Core to Core + Console, and back | pass | pass | pass | pass | pass | pass |
| Reinstall | pass | pass | pass | pass | pass | pass |
| Update old to new (re-run installer) | pass | pass | pass | pass | pass | pass |
| Roll back to old (re-run with old archive) | pass | pass | pass | pass | pass | pass |
| Missing / truncated archive (exit 1 / 2): install untouched | pass | pass | pass | pass | pass | pass |
| Host step fails mid-update, same command resumes | pass | pass (profile switch) | pass | pass | pass | pass |
| Plugin loaded while failed | old | new | **none** | **none** | old | old |
| Uninstall: host lists no skill-heaven plugin | pass | pass | pass, **see D2** | pass | pass | pass |
| Unrelated user skill, host-installed plugin, sentinel files byte-identical | pass | pass | pass | pass | pass | pass |
| Seeded settings sentinel kept (file rewritten by the host) | pass | pass | pass | pass | pass | pass |
| Installed MCP server: `initialize` + `tools/list` | pass | pass | pass | pass | pass | pass |
| Host-level load check | `mcp list` Connected | `--mode rpc get_commands` lists the commands | `mcp list` | `plugin details` | `plugins list` enabled | `plugin list` |
| session | not run here | blocked | blocked | blocked | blocked | blocked |

Leftovers after uninstall (host behaviour unless in D2): claude keeps its cache directory, plugin
names in `~/.claude.json` and the marketplace entry; codex keeps the marketplace entry; grok keeps
the two names in `[plugins].enabled`. (The claude and codex marketplace entries are D2, fixed below.)

## Launcher route (`install.sh`, claude 2.1.357 on PATH)

| Step | Class | Result |
|---|---|---|
| Fresh install (old); plugin registered from git | structural | pass |
| Six installed `~/.local/bin/*-zero --print`, old and new | dry-run | pass, all exit 0 |
| Re-run updates the launchers | structural | pass |
| Re-run delivers the new Claude plugin bytes | structural | **fail**: `already at the latest version (0.1.3)`, cache stays old while the launchers are new |
| Failed download; roll back; uninstall; unrelated files and settings sentinel | structural | pass |
| `claude-zero --version` | dry-run | prints Claude Code's version, not the door's |

## Same version string: which host command delivers new bytes?

Old installed, then the installer re-run **without** `--register` (its default: stage only), then
the host's own command.

| Host | Command | Exit | Bytes after |
|---|---|---|---|
| claude (directory marketplace) | none needed: read in place from the staged folder (`plugin list`: `Read from:`) | | new |
| pi (local package) | none needed: loads the staged folder; `pi update --extensions` is a no-op | 0 | new |
| codex | `codex plugin marketplace upgrade` | 0 | **old** (Git marketplaces only) |
| codex | `codex plugin add skill-heaven@gaia-skill-heaven` again | 0 | new |
| codex | `plugin remove` + `add` | 0 | new |
| grok | `grok plugin update` (documented) | 0 | **old**, while saying `local symlink, already live` (it holds a copy) |
| grok | `grok plugin install <dir> --trust` again | 1 | **old** |
| grok | `plugin uninstall` + `install` | 0 | new |
| hermes | `hermes plugins update skill-heaven` | 1 | **old** (`Not possible to fast-forward`: every staging is a new root commit) |
| hermes | `plugins install file://<dir> --enable` again (documented "reinstall") | 1 | **old** |
| hermes | `plugins install … --enable --force` | 0 | new |
| hermes | `plugins remove` + `install` | 0 | new |
| agy | `agy plugin install <dir>` again | 0 | new |
| agy | `plugin uninstall` + `install` (documented) | 0 | new |

With `--register` the installer runs working commands on every host (the matrix above). None of
the other hosts keys on the version string: the version-string defect is specific to Claude Code's
git marketplace, which `install.sh` and the `/plugin` route use.

## #34: criteria against the current contract

| Criterion | State | Reason |
|---|---|---|
| No forced manual update | **breaks** | every installer-route update is a re-run by the person; no updater exists |
| Consistent across delivery methods | **breaks** | the two tables above: six different behaviours |
| Silent / does not interrupt | met trivially | nothing runs in the background (and none was added) |
| Rollback | met | re-run with the older archive on every host; not documented in `INSTALL-PROFILES.md` |
| Version pinning for M0 | met for install and CI | `SKILL_HEAVEN_REF` / archive URL; compat pins |
| A fix reaches all users | **breaks** | git-marketplace installs keep the old `0.1.3` bundle |
| Correlate a regression with a version | **breaks** | both builds report plugin `0.1.3` and MCP `serverInfo` `0.1.0`; `profile.json` records no ref |
| No launcher / plugin mismatch | **breaks** | reproduced by `install.sh` above |

## Defects

Fixed in this change:

- **D0**: `install.sh` and `install.ps1` swallowed a failed `claude plugin` step and still printed
  "Claude plugin ready"; they also recorded ownership of a marketplace or plugin whose add had
  failed, so a later uninstall could remove one the installer never added. Regression tests:
  `test/installer-onboarding.test.ts`. `install.ps1` is covered textually there; native Windows CI
  runs its success path only.

Found by the matrix above (run at `b5db7d7`) and fixed afterwards; verification below:

- **D1, high**: every installer re-run on Claude Code erased the person's plugin options: the update
  steps were `plugin uninstall` + `plugin install`, and uninstall deletes `pluginConfigs`
  (`--keep-data` does not keep them).
- **D2, high**: uninstall left the `gaia-skill-heaven` marketplace pointing at the deleted folder.
  On codex 0.179.0 `codex plugin list` then exited 1 and listed nothing, unrelated plugins included.
- **D3**: the printed update steps did not deliver on grok (`plugin update`) or hermes
  ("reinstall" without `--force`).

Not fixed:

- **D4**: no build identity is visible after install (the version row of the #34 table).

## D1 to D3 after the fix

Run at `5dfacc6` on Linux, throwaway `HOME`, the real `install-agent-plugin.sh` with `--register`.
Claude Code 2.1.318, 2.1.352 and 2.1.357, same result on all three:

| Step | `zero_cuts`, `skill_url`, `session_context` | Core bytes loaded |
|---|---|---|
| Re-run, same version | kept | new |
| Re-run, raised version (fixture) | kept | new, version `0.1.9` |
| Core + Console to Core (console turned off), re-run | kept | new |
| Core to Core + Console | kept, console on | new |
| Full to Core with the console already turned off by hand | kept | |
| Uninstall | removed with the plugins | marketplace gone; unrelated marketplace and plugin stay |
| Uninstall after registering over a git marketplace of the same name | | the git source is registered again; the plugin installed from it is removed |

A source pinned as `….git#rel` or `owner/repo@rel` comes back with its ref (2.1.318 and 2.1.357).

What the host commands do:

- `plugin update` keeps options. A directory marketplace is read in place, so it delivers with an
  unchanged version too.
- `plugin uninstall` deletes options, with or without `--keep-data`. So does `marketplace remove`.
- `disable` keeps them, and works after the marketplace stops listing the plugin (`install` does
  not). It exits 1 on an already disabled plugin; the installer then confirms with `plugin list`.

Operations the previous installer (`origin/main` at `856bbec`) left unfinished, one injected failure
per step: Core update (3 steps), Core + Console update (6), both switches, and registration (2). On
all three Claude versions the new installer's re-run finished each one, and its
`--uninstall --register` left no plugin and no marketplace. A plugin removed by hand is put back by
a re-run and does not block uninstall. A killed process (a `pending` step) is covered by unit tests
only.

codex 0.179.0: Core and Core + Console, install, re-run, uninstall, with an unrelated plugin:
`codex plugin list` exits 0 and lists it. On 0.166.0 and 0.179.0, with an unrelated local marketplace
whose folder is gone, `marketplace list` exits 1: the uninstall exits 1 and keeps the folder, and
finishes once that marketplace is removed.

Full to Core without `--register`: the printed console commands, run after Core is staged, exit 0 on
codex, pi, grok, hermes, agy and claude.

grok 1.0.116 and hermes 1.0.8 (run before the later installer changes; these commands did not
change): old installed, new staged without `--register`, then the printed command exactly as written
in the compat table: the host's copy is new.

## Removals a host cannot confirm

Run at `4fac0e9`, throwaway `HOME`, pi 1.10.0, grok 1.0.116, hermes 1.0.8, the real
`install-agent-plugin.sh`. Same result on all three:

| Case | Exit | Folder | Plugin listed | Output |
|---|---|---|---|---|
| Clean Core install, uninstall | 0 | gone | no | registrations removed |
| Plugin removed with the host's command, then uninstall | 1 | gone | no | the manual command; no success line |
| Unfinished Core to Full switch, then a failing removal | 1 | gone | yes | the manual command; no success line |

The printed command, run afterwards, exits 0 and the plugin is no longer listed. The failing removal
was injected by a wrapper around the host binary. agy was not run.

Claude Code 2.1.357 and codex 0.179.0 at the same commit: clean Core + Console install and
uninstall; `origin/main`'s installer (`f5cbdbf`) interrupted on the third update command, then
finished by the new re-run, or removed by the new uninstall. No plugin or marketplace entry is left.

## hermes install route

No current package: PyPI stops at `0.19.0`; the npm name is an unofficial bridge. Official
release `v1.0.8` (commit `a6a705983d77be85fa50121eb5f7768f4f6c321d`, the latest release on
2026-12-23), as the unprivileged user:

```bash
git clone --depth 1 --branch v1.0.8 https://github.com/NousResearch/hermes-agent.git
git -C hermes-agent rev-parse HEAD                     # a6a7059…
python3 -m venv uvtool && uvtool/bin/pip install uv==0.13.5
(cd hermes-agent && UV_PROJECT_ENVIRONMENT=$HOME/hermes-venv ../uvtool/bin/uv sync --frozen --no-dev)
$HOME/hermes-venv/bin/hermes --version                 # Hermes Agent v1.0.8 … local a6a705983d77
node scripts/compat-check.mjs hermes --pin 1.0.8       # 4/4 pass; --pin 1.0.7 fails (negative control)
```

`--python 3.13` is refused by that lockfile (it covers Python 3.14 up). The vendor bootstrap at
`hermes-agent.nousresearch.com/install.sh` was read, not run: it follows the latest release and
installs more than a probe needs.

## #206: what blocks each item (agy 1.6.3)

Install of Core + Console into a disposable `HOME` succeeds and `agy plugin validate` passes both
pieces. Any session stops at sign-in: `agy -p` prints an OAuth URL and times out; `agy models`
says to sign in; `agy acp` answers `initialize` (auth methods: Google OAuth, Gemini API key,
agent platform) and returns `Authentication required` to `session/new`.

| #206 item | State | Missing |
|---|---|---|
| Installed carrier in a real native session | blocked | a signed-in Antigravity account (`agy login`) on the probing host |
| Execute the installed report | partly: the installed `scripts/heaven.mjs --host agy` runs from the plugin directory and prints the 8-line report (run by `node`, not by agy) | the same session |
| One Core preview through the host under normal permissions | blocked; outside the host, the installed MCP server returned `previewed=1 summoned=0` | the same session |
| Bind that exact `sessionRoot` to the installed report | partly: bound outside the host, report shows 1 receipt | the same session |
| Sanitized receipt of version, model, permissions, invocation, output | blocked | the same session |
| Tool execution confirmed independently of self-report | blocked | the same session |

A Gemini API key would also sign in, but is a separately billed credential and was not sought.

## Limits

- The lifecycle matrix ran claude 2.1.357 only, before the fixes; D1 to D3 names its own versions.
- The grok and hermes commands are the POSIX form for the default install folder, and cover the
  Core piece. They were not run on Windows.
- Claude's marketplace auto-update setting was not probed.
- Windows and macOS were not run.
