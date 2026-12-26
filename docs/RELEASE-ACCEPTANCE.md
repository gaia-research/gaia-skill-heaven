# Release acceptance — fresh install of `main`

Skill Heaven is a live tool whose research claims stay provisional. This document is
the receipt for the first half of that sentence: **a clean install of what is on GitHub
`main` behaves like the product the merged code describes.** It is reproducible —
`node scripts/release-acceptance.mjs` runs every check below and prints the receipt.

It is deliberately *not* a claim about behaviour-aware composition (SPEC INV-10 stands,
unmet), about what a rung means in behaviour, or about any harness other than the ones
named. It makes the product's own claims checkable.

## How it is run

The script installs through the **public installer** (`install.sh`, which downloads the
GitHub archive and registers the Claude marketplace plugin) into a throwaway `HOME` and
`CLAUDE_CONFIG_DIR`, so no developer cache is involved, then checks the installed
artifacts — never the working tree:

| phase | what is checked |
| --- | --- |
| 1 · install | the installer exits 0 and registers `skill-heaven@gaia-skill-heaven` |
| 2 · inventory | plugin listed and enabled; five commands; exactly one MCP server; installed bytes equal the repository at the tested commit; the MCP bundle is current (two rebuilds, no diff) |
| 3 · launcher plan | the *installed* `claude-zero --print`: strict MCP allowlist admits exactly one `skill-summon`; explicit permission flags win; a configured `defaultMode` is the only thing inherited; malformed settings fail |
| 4 · bundled MCP | over stdio, no model: the exact tool list, `summon` and `campaign` (`EXPECTED_MCP_TOOLS`); neutral server/tool/command text; a real summon returns a reference card; the shipped Arbor cache loads and its record is disclosed, not applied; ranking and refusal are identical with and without it |
| 5 · live sessions | real Claude Code sessions through the installed launcher: the exact MCP tool allowlist (`summon` and `campaign`), synthetic ambient MCP / skill / hook absent, user plugins absent, one real summon, permission modes behave as designed |
| 6 · no mutation | installed plugin tree, the operator's `settings.json` and plugin registries are unchanged |

**Raise the version first.** Claude Code updates an installed plugin only when its version
string changes, so files changed under an old version never reach people who already have it.
Every run records which plugins are in that state (`node scripts/check-plugin-versions.mjs`
prints the same list), plus manifests that disagree and numbers used before. `--release` makes it
a check: use it for a receipt that backs a version. **To roll back, raise the version in the same
commit as the revert:** a plain revert reuses the old number, and Claude Code then loads its old
cached copy of it.

**The site prints the last full run.** Add `--record`, and a complete run in which every check passed
writes `packages/site/src/data/receipt.json`. Commit it with the receipt below. Until then the site
says that the newest version has not been checked in full.

**Why phase 5 uses the operator's login.** A throwaway `CLAUDE_CONFIG_DIR` is logged out
(macOS keys the credential to the config directory), so model calls cannot run there. Phase
5 therefore runs under the operator's real home, **reading settings read-only**, against the
*freshly installed* plugin. The operator's `settings.json` and plugin registries are hashed
before and after to prove that. Pass `--no-live` to skip it.

**Why `sonnet`, not `haiku`.** Claude's `auto` permission mode is model-gated: with a small
model it silently falls back to `default`. A smaller model would make an inherited `auto`
look lost when Claude simply declined it, so the live phase defaults to `--model sonnet`.

## Findings recorded while building the receipt

- **Built-in plugins are not leaks.** Claude's own `cc-plugin-*@builtin` plugins appear in a
  clean-room session; they are not user or project settings. The check is that the only
  *non-builtin* plugin is the door, mounted from the fresh install, and that none of the
  operator's user-enabled plugins loaded.
- **The tool name depends on how the server was started.** `mcp__skill-summon__summon`
  when the `claude-zero` door admits its bundled server through `--mcp-config` under its own
  name; `mcp__plugin_skill-heaven_skill-summon__summon` (and `…__campaign`) after a
  marketplace install, where the server sits in the `plugin:…` namespace. Both are one
  bundled server with the same tools. The plugin's four commands (`/summon`, `/skill-heaven`,
  `/skill-hell`, `/skill-ultra`) list both names in `allowed-tools` for exactly the tools each
  already pre-approves (D-068), so neither install prompts for the summon tool. This receipt
  exercises the door, so its live checks use the first name.
- **"verbatim" in Arbor provenance lines.** The authority tripwire list bans `verbatim`
  (for "repeat this verbatim" instructions). Arbor's disclosure says a governed claim was
  "carried verbatim with their stated conditions" — a statement about how the data was
  handled. The scan therefore applies the full list to every line of a card except the
  `Arbor:` provenance lines, and the list minus that one word to JSON dumps.
- **Standing dose is historical.** The −28.9% figure was measured on Claude Code 2.1.216
  *before* the bundled summon MCP was admitted to the product floor (#143). The shipped
  floor adds that one server; its dose is not re-priced, and no surface may present the old
  figure as the current floor's.

## Receipt — 2026-12-26, GitHub `main` @ `2d4fab3` (0.1.16, the full run with live sessions)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `2d4fab3744c000dd57a913a6ed0300ffbb784c3c` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.16 · MCP bundle sha256 `44e08100…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

This is the run that the receipt below could not do on its host: phase 5, signed in. The plugin,
the packages and the installers at this commit equal those of `389a1e69`. The site prints this
record from `packages/site/src/data/receipt.json`, which `--record` writes.

**Not covered,** as before: Heaven, Hell or Ultra at work, the console, the other agents, and the
reason it gives when a summon fails. What Heaven and Hell do with the same vague request was watched
in separate sessions the same day, with Claude Code 2.1.358:
[`docs/evidence/two-directions-2026-12-26`](evidence/two-directions-2026-12-26/README.md).

## Receipt — 2026-12-25, GitHub `main` @ `389a1e69` (0.1.16, after #428 merged)

| | |
| --- | --- |
| Result | **Public install, upgrade chain, MCP stdio, launcher plan, Pi 1.10.0 stand-in & full CI passed** (`--release` version check passed; **Claude Code live Phase 5 not run on this host**) |
| Installed commit | `389a1e69e0c0575570e2d635014f6029a6813196` (GitHub `main`) |
| Plugin | `skill-heaven` 0.1.16 (`skill-heaven-console` 0.1.15, per-harness consoles 0.1.14) · MCP bundle sha256 `44e08100…` |
| Node · platform | v24.17.0 · Termux Android Linux (`android`, local) + GitHub Actions Linux / Windows / macOS |
| Negotiated MCP protocol | `2024-11-05` (direct stdio verification on installed bundle) |

**Scope of 0.1.16 (#428):** closes `#377` (Hermes `SKILL_HEAVEN_ZERO_CUTS=all` via narrow exact-match `SKILL_HEAVEN_ZERO_CUTS_SETTING: "${SKILL_HEAVEN_ZERO_CUTS}"` allowlist in portable `mcp.json`, with Pi adapter clearing it after `...env`) and `#385` (retained legacy `TREE_URL` + `TREE_NAMED_URL` pair with strict `http(s)` validation, canonical `parsed.href` handling, credential/query redaction, pre-redaction equality checks, and documented precedence/partial-pair rules).

**Public install and upgrade chain,** from GitHub archives (`install-agent-plugin.sh`) into a throwaway `HOME` / `SKILL_HEAVEN_PLUGIN_HOME`: fresh Core install of `0.1.14` (`0522ba8`) → upgrade to `0.1.15` (`51d51a0b`) → upgrade to `0.1.16` (`main` @ `389a1e69`), followed by clean `--uninstall`. Installed `mcp/skill-summon.mjs` matched `main` byte-for-byte (`sha256: 44e08100…`).

**Installed MCP bundle over stdio (no model):** exact tool list `summon, campaign`; live `summon` returned a 11,650-byte result (`isError: false`); nonsense query returned an explicit refusal; Hermes-style stripped environment with `SKILL_HEAVEN_ZERO_CUTS_SETTING=all` refused (`isError: true`); legacy `TREE_URL` + `TREE_NAMED_URL` containing credentials and query strings scrubbed all secrets and query strings from attribution and error text.

**Launchers (`install.sh`),** installed from GitHub `main` (`389a1e69`) into a throwaway `SKILL_HEAVEN_HOME`: installed `agy-zero --print` omits `--dangerously-skip-permissions` (`#342` / `#426`), installed `claude-zero --print` enforces `--strict-mcp-config`, and `install.sh --uninstall` removed the install cleanly.

**Real harnesses & authenticated sessions:**
- **Authenticated live Antigravity (`agy 1.6.4`, Linux/Termux, `Gemini Helium (Low)`):** verified `#342` (`#426`) A/B on real `HOME` with ephemeral `--settings '{"toolPermission":"request-review"}'` and `--no-server`: default `agy-zero -p` preserved `request-review` and denied unsandboxed bash; explicit `-- --dangerously-skip-permissions` entered `always-proceed`. (`--isolate-home` headless returned `authentication failed or timed out` on this host.)
- **Real Pi `1.10.0` (stand-in model, local on `389a1e69`):** 38/38 checks of `scripts/compat-check.mjs pi --pin 1.10.0` passed, including `SKILL_HEAVEN_ZERO_CUTS=all`, unset cut, and `SKILL_SOURCE`.
- **GitHub Actions CI (credential-free; 26/26 passed on candidate `c6ef3ad5`, identical files to `389a1e69`; `CI`, `CodeQL`, `Harness compat` green on `main` @ `389a1e69`):** structural/dry-run CLI compatibility checks on pinned `claude-code 2.1.357`, `codex 0.179.0`, `grok 1.0.116`, `hermes 1.0.8`, `pi 1.10.0`, and `agy 1.5.2`; stand-in-model harness compatibility jobs (`real harnesses (windows-latest)` and `real harnesses (macos-latest)`, no credentials or signed-in sessions); native test suites (`Platforms/native (windows-latest)`, `Platforms/native (macos-latest)`, Linux `CI/build`); `CI/windows-installers`; and `CodeQL`.
- **Not run / verification limits:** live signed-in Claude Code Phase 5 (`scripts/release-acceptance.mjs`) could **not** run on this Termux Android host because the platform-native `claude` binary is unavailable here. `packages/site/src/release.ts` (`RECEIPT`) therefore retains the `0.1.14` 82/82 live Claude Code receipt rather than claiming an unrun live Claude Code session. No signed-in sessions were run on CI or on Windows, macOS, Codex, Pi, Grok, or Hermes.

## Receipt — 2026-12-25, GitHub `main` @ `51d51a0b` (0.1.15, after #330 merged)

| | |
| --- | --- |
| Result | **Public `main` CI 4/4 workflows green (credential-free) + local `0.1.14 → 0.1.15` install/upgrade/MCP stdio verified** (**Claude Code live Phase 5 not run on this host**) |
| Installed commit | `51d51a0b3d7730af1b9747e90212d771c2646d2e` (GitHub `main`) |
| Plugin | `skill-heaven` 0.1.15 (`skill-heaven-console` 0.1.14, per-harness consoles 0.1.13) · MCP bundle sha256 `f76ded08…` |
| Node · platform | v24.17.0 · Termux Android Linux (local) + GitHub Actions Linux / Windows / macOS |

**Scope of 0.1.15 (#330):** holiday integration reconciled after upstream `gaia-research/gaia-skill-tree#2761` merged, verifying live `https://gaiaskilltree.com/graph/arbor/{edges.json,runtime/index.json,skill-index.json}` publication endpoints while preserving Ascension fixes (`#391` `settingPassed(env)` guard on `ARBOR_PUBLICATION_PATH`, `standInFolder` disclosure, `#400` confined-file Windows behavior) and adding `docs/RELEASE-AND-ROLLBACK.md`.

**Verified:** local `0.1.14 → 0.1.15` Core upgrade, Core → Full (`pi`) staging, installed `mcp/skill-summon.mjs` live stdio summon (`11,647` bytes) + `SKILL_HEAVEN_ZERO_CUTS=all` refusal, and clean `--uninstall`; public `main` @ `51d51a0b` passed all four credential-free workflows (`CI`, `CodeQL`, `Platforms` [Windows + macOS native test suites], and `Harness compat` [structural/dry-run Linux CLI checks + stand-in-model Windows and macOS harness compatibility jobs]). **Not run / verification limits:** live signed-in Claude Code Phase 5 was not run on this host (same Termux native `claude` binary limit as `0.1.16`), and no signed-in sessions were run on CI or on Windows, macOS, Codex, Pi, Grok, Hermes, or Antigravity for `0.1.15`.

## Receipt — 2026-12-25, GitHub `main` @ `012593f` (previous release, 0.1.14, after #421 merged)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `012593f66860ee5a44c902c9a41546de32eeb38c` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.14 · MCP bundle sha256 `d5b776a3…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 82 of the 0.1.9 receipt below. They do not cover the main fix of this release.

**The reason of a failed summon,** with the installed bundle and a client on the official MCP
TypeScript SDK that lists the tools first, no model: the skill source did not exist. With 0.1.13 the
client threw a schema error; with 0.1.14 it got our text. A summon that works gave the same result
in both.

**The inherited conversation id** was not checked from this install. It was checked in review on the
same source files with real Grok 1.0.116, started without `grok-zero`. The author also ran real Grok
through `grok-zero`; the review did not repeat that. Antigravity was not tested.

**Update from 0.1.13,** same day, in a throwaway config: `claude plugin marketplace update` and
`claude plugin update` moved both plugins to `skill-heaven` 0.1.14 and console 0.1.13. The installed
plugin files equal `main` apart from Claude Code's own `.in_use` marker.

**Launchers,** installed from the same commit with `install.sh`: 18 of 18 checks of
`scripts/compat-launchers.mjs`, with real Claude Code 2.1.357, Codex 0.179.0 and Grok 1.0.116 and a
local stand-in for the model.

**Other harnesses,** on the release candidate, whose files equal those of the tested commit: the
checks of `scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116 with
the same stand-in. These are not part of the 82.

**Windows and macOS:** CI passed on `0955581`, whose files equal those of the tested commit. No
signed-in session was run there.

## Receipt — 2026-12-25, GitHub `main` @ `9ed3df5` (previous release, 0.1.13, after #418 merged)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `9ed3df514a72d921b9de4825503b692622e59768` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.13 · MCP bundle sha256 `b708bd26…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 82 of the 0.1.9 receipt below. They do not cover the main fix of this release.

**A session folder that is gone,** with the installed bundle over stdio, no model: the folder was moved
away between two summons. With 0.1.12 every later summon failed; with 0.1.13 the next one delivered
the skill into a new session and said what was lost.

**A lost Ultra campaign and Pi's folders** were not checked from this install. They were checked in the
review of #416, on the same source files, with the built server and real Pi 1.10.0 with a stand-in
model.

**Update from 0.1.12,** same day, in a throwaway config: with both plugins installed from `9658e1f`,
`claude plugin marketplace update` and `claude plugin update` moved them to `skill-heaven` 0.1.13
and console 0.1.12. The installed plugin files equal `main` apart from Claude Code's own `.in_use`
marker.

**Launchers,** installed from the same commit with `install.sh`: 18 of 18 checks of
`scripts/compat-launchers.mjs`, with real Claude Code 2.1.357, Codex 0.179.0 and Grok 1.0.116 and a
local stand-in for the model.

**Other harnesses,** on the release candidate, whose files equal those of the tested commit: the
checks of `scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116 with
the same stand-in. These are not part of the 82.

**Windows and macOS:** CI passed on `3877b8d`, whose files equal those of the tested commit. No
signed-in session was run there.

## Receipt — 2026-12-25, GitHub `main` @ `6780fd7` (0.1.12, after #413 merged)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `6780fd7feebf970a098648bf6365b8d7642809f3` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.12 · MCP bundle sha256 `0817eaeb…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 82 of the 0.1.9 receipt below. They do not cover the two fixes of this release.

**A failed session start (#409),** with the installed bundle over stdio, no model: the temp folder was
missing at the first summon and there again at the second. With 0.1.11 the second summon failed with
the first one's error; with 0.1.12 it delivered the skill. Eight first summons at once still all work
(24 of 24).

**The `skill-summon` command (#412)** is not part of the plugins and was not run from this install; it
was checked in the review of #410, on the same source files.

**Update from 0.1.11,** same day, in a throwaway config: with both plugins installed from `af52393`,
`claude plugin marketplace update` and `claude plugin update` moved them to `skill-heaven` 0.1.12
and console 0.1.11. The installed plugin files equal `main` apart from Claude Code's own `.in_use`
marker.

**Launchers,** installed from the same commit with `install.sh`: 18 of 18 checks of
`scripts/compat-launchers.mjs`, with real Claude Code 2.1.357, Codex 0.179.0 and Grok 1.0.116 and a
local stand-in for the model.

**Other harnesses,** on the release candidate, whose files equal those of the tested commit: the
checks of `scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116 with
the same stand-in. These are not part of the 82.

**Windows and macOS:** CI passed on `23ec548`, whose files equal those of the tested commit. No
signed-in session was run there.

## Receipt — 2026-12-25, GitHub `main` @ `aeffcfa` (0.1.11, after #408 merged)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `aeffcfa698578f04cc4892e8ab7b9aea6988fe5a` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.11 · MCP bundle sha256 `229fd860…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 82 of the 0.1.9 receipt below. They summon one skill at a time, so the main fix of
this release was checked separately.

**Several first summons at once,** with the installed bundle over stdio, no model: eight named skills
from GitHub in a fresh session, three sessions each. With 0.1.10, 21 of 24 failed with `EEXIST`;
with 0.1.11 all 24 were delivered.

**Update from 0.1.10,** same day, in a throwaway config: with both plugins installed from `6f70409`,
`claude plugin marketplace update` and `claude plugin update` moved them to `skill-heaven` 0.1.11
and console 0.1.10. The installed plugin files equal `main` apart from Claude Code's own `.in_use`
marker.

**Launchers,** installed from the same commit with `install.sh`: 18 of 18 checks of
`scripts/compat-launchers.mjs`, with real Claude Code 2.1.357, Codex 0.179.0 and Grok 1.0.116 and a
local stand-in for the model.

**Other harnesses,** on the release candidate, whose files equal those of the tested commit: the
checks of `scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116 with
the same stand-in. These are not part of the 82.

**Windows and macOS:** CI passed on `d265d8e`, whose files equal those of the tested commit. No
signed-in session was run there, and the failure rates above were measured on Linux only.

## Receipt — 2026-12-24, GitHub `main` @ `d390353` (0.1.10, after #405 merged)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `d390353a51060ccce3c511e861bd7f231ad5ad84` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.10 · MCP bundle sha256 `e1a25faf…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

A security fix for all systems: an address that starts with a dash is refused as a skill source.
The checks are the 82 of the 0.1.9 receipt below. They do not cover the offline copies, the refusal
of repositories that want a login, or the start time of `codex-zero`; those were checked in the
reviews of #401, #403 and #402.

**Update from 0.1.9,** same day, in a throwaway config: with both plugins installed from
`3a6ce4e`, `claude plugin marketplace update` and `claude plugin update` moved them to
`skill-heaven` 0.1.10 and console 0.1.9. The installed plugin files equal `main` apart from Claude
Code's own `.in_use` marker. A skill linked by branch works offline only after it was summoned once
online with 0.1.10.

**Launchers,** installed from the same commit with `install.sh`: 18 of 18 checks of
`scripts/compat-launchers.mjs`, with real Claude Code 2.1.357, Codex 0.179.0 and Grok 1.0.116 and a
local stand-in for the model.

**Other harnesses,** on the release candidate, whose files equal those of the tested commit: the
checks of `scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116 with
the same stand-in. These are not part of the 82.

**Windows and macOS:** CI passed on `602a69a`, whose files equal those of the tested commit. No
signed-in session was run there.

## Receipt — 2026-12-24, GitHub `main` @ `3a6ce4e` (0.1.9, after #392 merged)

| | |
| --- | --- |
| Result | **82 / 82 checks passed** (`--release`) |
| Installed commit | `3a6ce4e0919c3a68a23996e27a236a9371d195b8` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.9 · MCP bundle sha256 `07f116fa…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 81 listed under the 0.1.4 receipt below, with the limits noted for 0.1.5, and one
new one: `claude-zero` now writes the summon cut into its session settings, and the run pins that
entry exactly.

**Update from 0.1.8,** same day, in a throwaway config: with both plugins installed from
`b969387`, `claude plugin marketplace update` and `claude plugin update` moved them to
`skill-heaven` 0.1.9 and console 0.1.8. The installed plugin files equal `main` apart from Claude
Code's own `.in_use` marker.

**Other harnesses,** from the same commit, with a local stand-in for the model: the checks of
`scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116, now with
`SKILL_SOURCE` (#378). `/summon` through `codex-zero` and `grok-zero` was run with the real programs
on `94166a3` (same product files). In `agy-zero` it was run with a stand-in program only. These are
not part of the 82.

**Windows:** the plugin installer was run for real with npm-installed Claude Code 2.1.357 and Codex
0.179.0 on Windows Server 2025, before the last change to `install.ps1` (#390). Native macOS and
Windows passed on `b43ca27`, whose product files equal those of the tested commit.

## Receipt — 2026-12-24, GitHub `main` @ `b969387` (0.1.8, after #387 merged)

| | |
| --- | --- |
| Result | **81 / 81 checks passed** (`--release`) |
| Installed commit | `b96938766bf72e195b06a58572f876d31ba78d58` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.8 · MCP bundle sha256 `f5d0d108…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

A security fix, mainly for Windows: the summon server starts `git` by its full path from PATH.
The checks are the 81 listed under the 0.1.4 receipt below, with the limits noted for 0.1.5.

**Update from 0.1.7,** same day, in a throwaway config: with both plugins installed from
`ac478de`, `claude plugin marketplace update` and `claude plugin update` moved them to
`skill-heaven` 0.1.8 and console 0.1.7. The installed plugin files equal `main` apart from Claude
Code's own `.in_use` marker.

**Other harnesses,** from the same commit, with a local stand-in for the model: the checks of
`scripts/compat-check.mjs` passed on real Pi 1.10.0, Codex 0.179.0 and Grok 1.0.116. These are not
part of the 81.

Native macOS and Windows passed on `e4aa5b7`, whose files equal those of the tested commit apart
from the 0.1.7 receipt.

## Receipt — 2026-12-24, GitHub `main` @ `ac478de` (0.1.7, after #381 merged)

| | |
| --- | --- |
| Result | **81 / 81 checks passed** (`--release`) |
| Installed commit | `ac478deeaea20d62c6cd6c8bd6a2397524f12341` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.7 · MCP bundle sha256 `94e60192…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 81 listed under the 0.1.4 receipt below. The limits noted for 0.1.5 apply here
too: this login had no enabled plugins and no permission mode of its own.

**Update from 0.1.6,** same day, in a throwaway config: with both plugins installed from
`a1cc0c6`, `claude plugin marketplace update` and `claude plugin update` moved them to
`skill-heaven` 0.1.7 and console 0.1.6. The installed plugin files equal `main` apart from Claude
Code's own `.in_use` marker.

**Other harnesses,** from the same commit, with a local stand-in for the model: real Pi 1.10.0,
Codex 0.179.0 and Grok 1.0.116 sent the text of all five typed commands, Pi also in print and JSON
mode (#371). On each, `SKILL_HEAVEN_ZERO_CUTS=all` made the server refuse a summon, and without the
variable it answered (#374). These are not part of the 81. Hermes ignores that variable (#377).

Native macOS and Windows passed on `58e1990`, whose files equal those of the tested commit.

## Receipt — 2026-12-23, GitHub `main` @ `a1cc0c6` (0.1.6, after #365 merged)

| | |
| --- | --- |
| Result | **81 / 81 checks passed** (`--release`) |
| Installed commit | `a1cc0c65ae22a9cbdb3850a30b49a74577009454` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.6 · MCP bundle sha256 `01f052d9…` (unchanged from 0.1.5) |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 81 listed under the 0.1.4 receipt below. The limits noted for 0.1.5 apply here
too: this login had no enabled plugins and no permission mode of its own.

**Update from 0.1.5,** same day, in a throwaway config: with both plugins installed from
`48f9cd7`, `claude plugin marketplace update` and `claude plugin update` moved them to
`skill-heaven` 0.1.6 and console 0.1.5. The installed plugin files equal `main` apart from Claude
Code's own `.in_use` marker. A bare `/skill-hell high` then ran in a signed-in session (#366).

**Other harnesses,** from the same public commit, with a local stand-in for the model: Grok 1.0.116
and 1.0.119 sent the text of all five typed commands (#366). Hermes 1.0.8 loaded
`/skill-heaven:skill-hell high` and `/skill-heaven:summon` typed in its terminal (#368). These are
not part of the 81.

Native macOS and Windows passed on `e6a452b`, whose files equal those of the tested commit.

## Receipt — 2026-12-23, GitHub `main` @ `48f9cd7` (0.1.5, after #354 merged)

| | |
| --- | --- |
| Result | **81 / 81 checks passed** (`--release`) |
| Installed commit | `48f9cd77568d4c351365743e9a64f47ee799aa99` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.5 · MCP bundle sha256 `01f052d9…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` |

The checks are the 81 listed under the 0.1.4 receipt below; only the commit, version and bundle hash
differ in the output. The live phase planted an MCP server, a skill, a session hook and a
permission mode, and none of them leaked. As in 0.1.4, this login had no enabled plugins and no
permission mode of its own. Keeping such plugins out was checked on the composed plan (phase 3)
and, with none to keep out, also live (phase 5). Inheriting a configured mode was tested only on
the composed plan. Other harnesses are not part of this script.

**Update from 0.1.4,** same day, in a throwaway config: with both plugins installed from
`56c0cac`, `claude plugin marketplace update` and `claude plugin update` moved them to
`skill-heaven` 0.1.5 and console 0.1.4. The installed files equal `main` apart from Claude Code's
own `.in_use` marker. The same incomplete campaign plan, sent to each installed server, was
refused for one gap by 0.1.4 and for all six at once by 0.1.5 (#350).

Native macOS and Windows passed on `1ca44dc`, the final head of #354. Its files equal those of
the tested commit, `48f9cd7`.

## Receipt — 2026-12-23, GitHub `main` @ `56c0cac` (0.1.4, after #347 merged)

| | |
| --- | --- |
| Result | **81 / 81 checks passed** (`--release`) |
| Installed commit | `56c0cac56202893ed22e9ee607d148ea15813b7b` (GitHub `main`) |
| Claude Code | 2.1.357 |
| Plugin | `skill-heaven` 0.1.4 · MCP bundle sha256 `00c7a78e…` |
| Live model | `claude-sonnet-5-6` |
| Node · platform | v22.24.0 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` (`2026-07-28` is **not** negotiated by the pinned SDK) |

Taken in a Linux cloud container with that container's own login. Its `settings.json` listed no
enabled plugins and no permission mode, so "such plugins stay out" and "the configured mode is
inherited" were not exercised in a live session here; phase 3 checks both on the composed plan. Codex, Grok, Hermes, Pi and Antigravity are not part of this script.

**Update from the previous release,** same day and version, in a throwaway config: with both
plugins installed from `36ea3d7` (`skill-heaven` 0.1.3, console 0.1.2), `claude plugin
marketplace update` and `claude plugin update` moved them to 0.1.4 and 0.1.3. The installed files
equal `main` apart from Claude Code's own `.in_use` marker, the stored `session_context=on`
still produced its one startup line, and the session listed `summon` and `campaign`.

The native macOS job had not run on this exact commit when it was merged: GitHub had no runner.
It had passed on an earlier commit of the release branch (`7b110ee`) and on #348 (`6134142`). Shortly after
the merge it passed on `d4062e5`, the release branch's final head, whose files equal this commit's.

### Checks

```text
· tested commit (GitHub main): 56c0cac56202893ed22e9ee607d148ea15813b7b
· checkout HEAD: 56c0cac56202893ed22e9ee607d148ea15813b7b
· claude: 2.1.357 (Claude Code)
· node: v22.24.0
· platform: linux x64
· install.sh sha256: 3d705be214034cd6
✔ repo checkout is clean
✔ the checkout's shipped paths are identical to GitHub main
· plugin versions that need raising: none
✔ release: every plugin's version covers its shipped files
✔ install.sh exits 0
✔ installer registered the Claude plugin
✔ claude-zero launcher linked
✔ plugin is listed and enabled
· plugin version: 0.1.4
✔ exactly one MCP server, skill-summon
✔ plugin installed into the throwaway config dir
✔ the five expected commands are present
✔ the five skills are present
✔ installed plugin bytes equal the repo at the tested commit
· MCP bundle sha256: 00c7a78e1c03dc68
✔ MCP bundle is current: a rebuild from source changes nothing
✔ a second rebuild also produces no diff
✔ product-floor plan composes
✔ strict MCP allowlist stays on
✔ exactly one --mcp-config, session-local
✔ the door MCP file declares exactly one server: skill-summon
✔ …and it points at the INSTALLED bundle
✔ the clean room mounts the installed door plugin
✔ project/user setting sources stay evicted
✔ inherited permissions.defaultMode is carried on the session settings
✔ …and is the ONLY permissions key
✔ …and the session settings hold nothing else but the statusline and the built-in switch
✔ …and that switch only turns off Claude Code's built-in plugin-authoring plugin
✔ allow/deny rules, hooks, env, MCP, plugins and directories do not leak
✔ the plan discloses what was inherited
✔ an explicit --permission-mode is forwarded verbatim
✔ …and wins: the configured mode is not injected
✔ an explicit --dangerously-skip-permissions is forwarded and wins
✔ no configured mode ⇒ nothing is injected
✔ malformed settings fail clearly (exit 2, named reason) instead of degrading
✔ …and no plan is emitted
✔ native reads no user file and injects nothing
✔ exact MCP tool allowlist is exposed: ["summon", "campaign"]
✔ server instructions state the reference-data boundary
✔ server instructions put standing permission only in the user's own /skill-hell command
✔ server instructions carry no authority phrase
✔ tool description is a lane filter, not authorization
· negotiated protocol: 2025-11-25
✔ a harmless summon call returns structured content
✔ the preview result carries no authority phrase (provenance wording excepted)
✔ composition is relevance-only and selection is unchanged
✔ the corpus and Arbor were read from the installed snapshot, not the live Tree
· installed Arbor publication: 22 subjects, 3 edges
✔ Arbor publication cache loaded with the installed 22 subjects and 3 declared edges
✔ the candidate joins the governed record content-pinned
✔ …and its applicability is disclosed as false (mutable-ref-unobserved)
✔ …and the inapplicable claims lens is not treated as consulted evidence
✔ band judgment is reported, not applied: no direction, relevance untouched
✔ inapplicable evidence fails closed (no direction from it)
✔ a real summon materializes one skill and returns a card
✔ …the card states it is a listing entry, not a grant
✔ …the card carries no authority phrase (full tripwire list, Arbor provenance lines excepted)
✔ …and it ranked by relevance only
✔ …the full result JSON carries no authority phrase (provenance wording excepted)
✔ control: read from the installed snapshot path too
✔ control: the empty publication really has no governed record
✔ ranking is IDENTICAL with and without the Arbor record
✔ refusal is IDENTICAL with and without the Arbor record
✔ a nonsense query is an honest refusal, not a forced match
· authored surfaces scanned for authority phrases: 20
✔ no installed command, skill or rendering asks to be treated as standing authority
✔ live: the session started
✔ live: exact MCP tool allowlist is the bundled summon and campaign tools
✔ live: exactly one MCP server, connected
✔ live: the synthetic ambient MCP server is absent
✔ live: the synthetic ambient project skill is absent
✔ live: the session lists no skill beyond the known bundled residuals and the door's own commands
· live: skills listed at session start: ["skill-heaven:skill-heaven","skill-heaven:skill-hell","skill-heaven:skill-ultra","skill-heaven:skill-zero","skill-heaven:summon","doctor"]
✔ live: the five plugin commands are present
✔ live: the only non-builtin plugin is the door, mounted from the FRESH install
· live: builtin plugins Claude itself adds (not user/project settings): ["cc-plugin-agents-md","cc-plugin-telemetry","cc-plugin-privacy","cc-plugin-flag-gate","cc-plugin-flag"]
✔ live: none of the operator's 0 user-enabled plugins leaked into the clean room
✔ live: the project SessionStart hook did not fire
✔ live: with no configured mode, the project's mode (plan) is NOT adopted
✔ live: the project's permissions.defaultMode (plan) did not leak
· live: model: claude-sonnet-5-6
· live: inherited permissionMode: default
✔ live: one summon call was made and returned a card
✔ live: the card names its reference-data nature
✔ live: the tool result carries no authority phrase (provenance wording excepted)
✔ live: an explicit --permission-mode plan wins over the inherited mode
✔ live: an explicit --dangerously-skip-permissions wins over the inherited mode
✔ the installed plugin tree is byte-identical after every run
✔ the operator's real settings.json is unchanged (read-only)
✔ the operator's real plugin registries never reference the throwaway install
✔ the repository checkout is untouched
```

## Receipt — 2026-11-04, GitHub `main` @ `f0b2084` (0.1.3, after #226 and #229 merged)

| | |
| --- | --- |
| Result | **76 / 76 checks passed** |
| Installed commit | `f0b2084932d38986c9e4c3d319bb7a684b3e5e2d` (GitHub `main`) |
| Claude Code | 2.1.318 |
| Plugin | `skill-heaven` 0.1.3 · MCP bundle sha256 `e43566de…` |
| Live model | `claude-sonnet-5-5` |
| Node · platform | v22.23.4 · Linux (linux x64) |
| Negotiated MCP protocol | `2025-11-25` (`2026-07-28` is **not** negotiated by the pinned SDK) |

This receipt was taken in a Linux cloud container, not on macOS. Phase 5 used that
container's own login, and settings were read-only and hashed before and after, as
the script requires. Codex, Grok, Hermes, Pi and Antigravity were not re-run in this
pass; they stay pinned at their earlier probes.

An earlier attempt to take this receipt before the merge, against the pushed PR head,
failed 75/76. `install.sh` registers the Claude marketplace from the GitHub git URL, so
the installed plugin was `main`'s 0.1.2 and the "installed plugin bytes equal the repo
at the tested commit" check failed on the four version manifests. That run is not a
receipt. The script itself was left unchanged, so it still installs `main`.

### Checks

```text
· tested commit (GitHub main): f0b2084932d38986c9e4c3d319bb7a684b3e5e2d
· checkout HEAD: f0b2084932d38986c9e4c3d319bb7a684b3e5e2d
· claude: 2.1.318 (Claude Code)
· node: v22.23.4
· platform: linux x64
· install.sh sha256: f90358e8f31bf10a
✔ repo checkout is clean
✔ the checkout's shipped paths are identical to GitHub main
✔ install.sh exits 0
✔ installer registered the Claude plugin
✔ claude-zero launcher linked
✔ plugin is listed and enabled
· plugin version: 0.1.3
✔ exactly one MCP server, skill-summon
✔ plugin installed into the throwaway config dir
✔ the five expected commands are present
✔ the five skills are present
✔ installed plugin bytes equal the repo at the tested commit
· MCP bundle sha256: e43566de893709fc
✔ MCP bundle is current: a rebuild from source changes nothing
✔ a second rebuild also produces no diff
✔ product-floor plan composes
✔ strict MCP allowlist stays on
✔ exactly one --mcp-config, session-local
✔ the door MCP file declares exactly one server: skill-summon
✔ …and it points at the INSTALLED bundle
✔ the clean room mounts the installed door plugin
✔ project/user setting sources stay evicted
✔ inherited permissions.defaultMode is carried on the session settings
✔ …and is the ONLY permissions key
✔ …and the session settings hold nothing else but the statusline
✔ allow/deny rules, hooks, env, MCP, plugins and directories do not leak
✔ the plan discloses what was inherited
✔ an explicit --permission-mode is forwarded verbatim
✔ …and wins: the configured mode is not injected
✔ an explicit --dangerously-skip-permissions is forwarded and wins
✔ no configured mode ⇒ nothing is injected
✔ malformed settings fail clearly (exit 2, named reason) instead of degrading
✔ …and no plan is emitted
✔ native reads no user file and injects nothing
✔ exactly one tool is exposed: summon
✔ server instructions state the reference-data boundary
✔ server instructions decide per use and authorize nothing
✔ server instructions carry no authority phrase
✔ tool description is a lane filter, not authorization
· negotiated protocol: 2025-11-25
✔ a harmless summon call returns structured content
✔ the preview result carries no authority phrase (provenance wording excepted)
✔ composition is relevance-only and selection is unchanged
✔ Arbor publication cache loaded with the governed record
✔ the candidate joins the governed record content-pinned
✔ …and the record's support is `inconclusive`
✔ …set by the human-curated interpretation c8d6b2cb
✔ band judgment is reported, not applied: no direction, relevance untouched
✔ inconclusive evidence fails closed (no direction from it)
✔ a real summon materializes one skill and returns a card
✔ …the card states it is a listing entry, not a grant
✔ …the card carries no authority phrase (full tripwire list, Arbor provenance lines excepted)
✔ …and it ranked by relevance only
✔ …the full result JSON carries no authority phrase (provenance wording excepted)
✔ control: the empty publication really has no governed record
✔ ranking is IDENTICAL with and without the Arbor record
✔ refusal is IDENTICAL with and without the Arbor record
✔ a nonsense query is an honest refusal, not a forced match
· authored surfaces scanned for authority phrases: 20
✔ no installed command, skill or rendering asks to be treated as standing authority
✔ live: the session started
✔ live: exactly ONE MCP tool, and it is the bundled summon
✔ live: exactly one MCP server, connected
✔ live: the synthetic ambient MCP server is absent
✔ live: the synthetic ambient project skill is absent
✔ live: the five plugin commands are present
✔ live: the only non-builtin plugin is the door, mounted from the FRESH install
· live: builtin plugins Claude itself adds (not user/project settings): ["cc-plugin-agents-md","cc-plugin-telemetry","cc-plugin-privacy","cc-plugin-plugin-authoring"]
✔ live: none of the operator's 0 user-enabled plugins leaked into the clean room
✔ live: the project SessionStart hook did not fire
✔ live: with no configured mode, the project's mode (plan) is NOT adopted
✔ live: the project's permissions.defaultMode (plan) did not leak
· live: model: claude-sonnet-5-5
· live: inherited permissionMode: default
✔ live: one summon call was made and returned a card
✔ live: the card names its reference-data nature
✔ live: the tool result carries no authority phrase (provenance wording excepted)
✔ live: an explicit --permission-mode plan wins over the inherited mode
✔ live: an explicit --dangerously-skip-permissions wins over the inherited mode
✔ the installed plugin tree is byte-identical after every run
✔ the operator's real settings.json is unchanged (read-only)
✔ the operator's real plugin registries never reference the throwaway install
✔ the repository checkout is untouched
```

## Receipt — 2026-10-04, GitHub `main` @ `fdfd94e` (previous release, 0.1.2)

| | |
| --- | --- |
| Result | **76 / 76 checks passed** |
| Installed commit | `fdfd94e408850146d6bf9a38a3fb39a6407d70c8` (GitHub `main`) |
| Claude Code | 2.1.288 (pinned) |
| Plugin | `skill-heaven` 0.1.2 · MCP bundle sha256 `2a58fbd7…` |
| Live model | `claude-sonnet-5-5` |
| Node · platform | v22.23.1 · macOS (darwin arm64) |
| Negotiated MCP protocol | `2025-11-25` (`2026-07-28` is **not** negotiated by the pinned SDK) |

Not re-run in this pass: Codex 0.146.0, Grok 1.0.5, Hermes 0.20.0, Pi 0.84.2 and
Antigravity — they stay pinned at their earlier probes
([`plugins/skill-heaven/PROBE.md`](../plugins/skill-heaven/PROBE.md)). No claim here depends on
them.

An earlier run of the same script on `e0f2e98` (before the site/copy PR #178 merged) also passed 76/76; this one is the receipt of record because it covers the merged release.

### Checks

```text
✔ repo checkout is clean
✔ the checkout's shipped paths are identical to GitHub main
✔ install.sh exits 0
✔ installer registered the Claude plugin
✔ claude-zero launcher linked
✔ plugin is listed and enabled
✔ exactly one MCP server, skill-summon
✔ plugin installed into the throwaway config dir
✔ the five expected commands are present
✔ the five skills are present
✔ installed plugin bytes equal the repo at the tested commit
✔ MCP bundle is current: a rebuild from source changes nothing
✔ a second rebuild also produces no diff
✔ product-floor plan composes
✔ strict MCP allowlist stays on
✔ exactly one --mcp-config, session-local
✔ the door MCP file declares exactly one server: skill-summon
✔ …and it points at the INSTALLED bundle
✔ the clean room mounts the installed door plugin
✔ project/user setting sources stay evicted
✔ inherited permissions.defaultMode is carried on the session settings
✔ …and is the ONLY permissions key
✔ …and the session settings hold nothing else but the statusline
✔ allow/deny rules, hooks, env, MCP, plugins and directories do not leak
✔ the plan discloses what was inherited
✔ an explicit --permission-mode is forwarded verbatim
✔ …and wins: the configured mode is not injected
✔ an explicit --dangerously-skip-permissions is forwarded and wins
✔ no configured mode ⇒ nothing is injected
✔ malformed settings fail clearly (exit 2, named reason) instead of degrading
✔ …and no plan is emitted
✔ native reads no user file and injects nothing
✔ exactly one tool is exposed: summon
✔ server instructions state the reference-data boundary
✔ server instructions decide per use and authorize nothing
✔ server instructions carry no authority phrase
✔ tool description is a lane filter, not authorization
✔ a harmless summon call returns structured content
✔ the preview result carries no authority phrase (provenance wording excepted)
✔ composition is relevance-only and selection is unchanged
✔ Arbor publication cache loaded with the governed record
✔ the candidate joins the governed record content-pinned
✔ …and the record's support is `inconclusive`
✔ …set by the human-curated interpretation c8d6b2cb
✔ band judgment is reported, not applied: no direction, relevance untouched
✔ inconclusive evidence fails closed (no direction from it)
✔ a real summon materializes one skill and returns a card
✔ …the card states it is a listing entry, not a grant
✔ …the card carries no authority phrase (full tripwire list, Arbor provenance lines excepted)
✔ …and it ranked by relevance only
✔ …the full result JSON carries no authority phrase (provenance wording excepted)
✔ control: the empty publication really has no governed record
✔ ranking is IDENTICAL with and without the Arbor record
✔ refusal is IDENTICAL with and without the Arbor record
✔ a nonsense query is an honest refusal, not a forced match
✔ no installed command, skill or rendering asks to be treated as standing authority
✔ live: the session started
✔ live: exactly ONE MCP tool, and it is the bundled summon
✔ live: exactly one MCP server, connected
✔ live: the synthetic ambient MCP server is absent
✔ live: the synthetic ambient project skill is absent
✔ live: the five plugin commands are present
✔ live: the only non-builtin plugin is the door, mounted from the FRESH install
✔ live: none of the operator's 3 user-enabled plugins leaked into the clean room
✔ live: the project SessionStart hook did not fire
✔ live: the user's configured defaultMode (auto) is inherited
✔ live: the project's permissions.defaultMode (plan) did not leak
✔ live: one summon call was made and returned a card
✔ live: the card names its reference-data nature
✔ live: the tool result carries no authority phrase (provenance wording excepted)
✔ live: an explicit --permission-mode plan wins over the inherited mode
✔ live: an explicit --dangerously-skip-permissions wins over the inherited mode
✔ the installed plugin tree is byte-identical after every run
✔ the operator's real settings.json is unchanged (read-only)
✔ the operator's real plugin registries never reference the throwaway install
✔ the repository checkout is untouched
```
