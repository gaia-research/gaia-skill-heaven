# PROBE: how Claude Code loads skills, 2.1.318 to 2.1.356 (2026-12-23)

**Host:** Linux x64 sandbox, Node `v24.22.1` · base commit `636c67c` · answers the re-probe asks in #326.
**No login and no model call.** Each CLI version came from npm into its own scratch prefix and ran
headless in a throwaway `HOME`. Its API address pointed at a recording stub on `127.0.0.1` with a
dummy key, so what the CLI would have sent to the model could be read directly.

- [`probe.mjs`](probe.mjs) is the whole probe: `node probe.mjs <path-to-claude> [cell ...]`.
  Set `DOOR_PLUGIN=<repo>/plugins/skill-heaven` to include the `product-floor` cell.
- [`results.jsonl`](results.jsonl) holds one line per cell and version. Every cell ran twice per version
  and both runs were identical (57 cells, 114 runs).

## Two signals, and why both are recorded

- **init**: `skills` in the CLI's own `system:init` event.
- **request**: the skills listing inside the request body. This is what a model would see.

They differ. `doctor` (and `design` on 2.1.318) appears at init and is **never** in the request.
`init`, `security-review` and `keybindings-help` are in the default request and are not init skills.
A count read from init alone is not the model-visible listing.

## Verified

"Marker" skills are the fixture's own, one per source: user, project, plugin, extra directory.
Results are the same on 2.1.354 and 2.1.356 in every cell. 2.1.318 differs only where stated.

| Cell | Flags | Markers in the request | Other skills in the request | Result |
|---|---|---|---|---|
| default | none | user, project | 14 (13 on 2.1.318, which lacks `claude-approvals`) | baseline |
| knob | `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1` | user, project | `plugin-authoring` | knob still honoured |
| setting | `--settings '{"disableBundledSkills":true}'` | user, project | `plugin-authoring` | same as the knob |
| T2 | `--disable-slash-commands` | none | none, and no Skill tool | still full suppression |
| T6 | T2 + `--plugin-dir` | none | none | still negative: plugin skills go too |
| T6-pre | `--plugin-dir` | user, project, plugin | same as default | re-admission works |
| T8 | `--setting-sources project` + `--plugin-dir` | project, plugin | same as default | user skills evicted |
| **T9** | T8 + knob + empty strict MCP | project, plugin | **`plugin-authoring`** | **no longer zero residual** |
| **curated** (what the door ships) | T9 with `--setting-sources ''` | plugin | **`plugin-authoring`** | project skills evicted, one residual |
| product-floor | curated, mounting `plugins/skill-heaven` | n/a | the door's 5 skills + `plugin-authoring` | one residual |
| **T9b** (benchmark floor) | T2 + `--setting-sources project` + knob + empty strict MCP | none | **none**, and no Skill tool | **floor still holds** |
| curated-builtin-off | curated + `--settings '{"enabledPlugins":{"cc-plugin-plugin-authoring@builtin":false}}'` | plugin | none | zero residual |
| T9-override | T9 + `--settings '{"skillOverrides":{"plugin-authoring":"off"}}'` | project, plugin | none | zero residual |
| add-dir | `--add-dir <extra>` | user, project, extra | same as default | loads, on all three versions |
| listed-dir-trusted | extra directory in `settings.local.json`, git project, both folders trusted | user, project, **extra** | same as default | **new since 2.1.318**: not loaded there |
| listed-dir | the same, no git repository and no trust | user, project | same as default | not loaded |
| listed-dir-project-only | trusted listing + T9 flags | project, plugin | `plugin-authoring` | the T9 flags keep the listed directory out |
| resume-T9 | default session, then `--resume` with the T9 flags | **user**, project, plugin | same as default | see below |
| resume-T9b | default session, then `--resume` with the T9b flags | **user, project** | same as default, but no Skill tool | see below |

**The residual is not new.** 2.1.318, the pinned version, already sends `plugin-authoring` on the curated
route. It belongs to the built-in `cc-plugin-plugin-authoring` plugin, which the knob does not cover.
`claude-zero-bench` already turns that plugin off on its curated route; `claude-zero` does not.

**Why a resumed session cannot go below its starting listing.** On resume, the init event is clean, but
the first turn's listing is still in the conversation history the CLI sends (message 1), and the new,
smaller listing is added after it. This agrees with the gate (a) verdict recorded on 2.1.216 and shows the
mechanism.

**The knob is documented now.** `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS` is in the vendor's
[environment variables page](https://code.claude.com/docs/en/env-vars), as the equivalent of the
`disableBundledSkills` setting (read 2026-12-23). It still needs a re-check on each upgrade.

### `claude plugin validate --strict`

| Target | 2.1.318 | 2.1.354 | 2.1.356 |
|---|---|---|---|
| `plugins/skill-heaven` | passes | not run | passes |
| `plugins/skill-heaven-console` | passes | **fails** | **fails** |
| repository root (marketplace) | not run | not run | passes |

The console failure is `--strict` treating warnings as errors. The ones read are TypeScript type
mismatches in the console's tests against the newer Mods types (for example, a missing `isCollapsed`).
Without `--strict`, which is how CI runs it, 2.1.353 passed with warnings on 2026-12-21 (PR #323).
None of the warnings read says that a file never loads.

## Not verified

- **Skills from MCP servers.** The vendor's [MCP page](https://code.claude.com/docs/en/mcp) says they are not
  supported with a custom API address, which this method needs. Whether they show up under the floor or
  curated routes is open. What was seen: with `--strict-mcp-config` and an empty config, no MCP server
  started, the `skill-heaven` plugin's own included.
- **A signed-in session.** Account-side features and server-managed settings could change the listing.
- **Model behaviour and token counts.** The stub always answers "ok".
- **The #123 live cells and release-acceptance phase 5.** Not run, so the CI pin stays at `2.1.318`.
- **macOS, Windows, interactive sessions, the desktop app.** Headless Linux only.
- **2.1.352 `pluginRedirects`** and the 2.1.349 change to uninstalled project plugins: not exercised.
