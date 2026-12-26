# Core / Core + Console — the two install profiles

**Status: design of record for #191 · #192 · #193 · #194 · #195.** Implementation guidance, not
ratification — decisions stay with `gaia-research/founder/RATIFICATION.md`; the product model is N13
(`docs/LADDER-FLOW.md`) and the console design is `docs/CONTROL-PLANE.md`.

Skill Heaven is one product compatible with agentic terminal harnesses. Its two outward-facing installation choices are **Core / Core + Console**; internal `core` / `full` identifiers and installer flags stay unchanged. Console includes the compact statusline, receipts and intentionally opened terminal views, not an always-open pane.

## Approved release boundary — PR #196 only

**5 accepted / 1 provisional**, approved by the founder as a revised release boundary, not a sixth acceptance pass. Claude Code, Pi, Codex, Hermes and Grok have earned runtime acceptance. Antigravity/Agy remains installable but its Console runtime is **provisional/unverified**: Core/Full registration succeeded and installed assets exist; installed-carrier invocation, native Core preview and exact sessionRoot binding are not accepted. Package registration does not prove native Console invocation. The narrow debt is [#206](https://github.com/gaia-research/gaia-skill-heaven/issues/206); see the [acceptance matrix](evidence/core-full-196/acceptance.md).

During that campaign the owner asked to keep `full` installed in the six harness homes on the test machine, and not to remove it as cleanup. That applied to that machine only; it is not a rule for other installs.

The two choices:

| Profile | You get | You do not get |
|---|---|---|
| **Core** | The Skill Heaven runtime: the summon engine, Skill Zero, Skill Heaven, Skill Hell and the Skill Ultra surface. | No console package, no persistent HUD, no pane, no console registration. |
| **Core + Console** | Core, **plus** the supported Skill Heaven console for your harness — Status, Lens, Session, Scope, Flow and Trust where the harness supports them. | A pixel-for-pixel copy of another harness's console. Hosts paint the same six surfaces differently. |

**Hooks, by profile (#123).** Core installs **no hooks**: `claude plugin details skill-heaven@gaia-skill-heaven`
reports `Hooks (0)` and no Skill Heaven hook event fires. Core + Console on Claude Code installs two `SessionStart`
command hooks in `skill-heaven-console`. The `startup|clear` hook prints one factual context line only when the
console's `session_context` option is `on` (default `off`; about 50 tokens per session by `chars4` when on). The
`resume|compact` hook adds the campaign digest only when that session has a live `/skill-ultra` campaign. Neither
summons, grants permission or changes the rung. Switching back to Core removes both with the console. Details and
evidence: `plugins/skill-heaven-console/README.md`, `docs/evidence/hooks-123/PROBE.md` and
`docs/evidence/claude-live-2026-12-23/PROBE.md`.

> **Core means no console. Core + Console means console.** That holds for fresh installs, updates,
> reinstalls, switches and uninstalls.

The `*-zero` launchers are a separate, optional axis. All four of these are valid:
**Core**, **Core + launcher**, **Core + Console**, **Core + Console + launcher**. A launcher is not an edition and not part of
either profile.

## Not the Gaia Ecosystem Desktop Mod

Skill Heaven is one product compatible with agentic terminal harnesses. “CLI” is
informal shorthand for its terminal experience, never a separate product name.
Core + Console adds Skill Heaven's supported terminal console/readout, **not** the separately
released Gaia Ecosystem Desktop Mod. That optional Skill Tree + Skill Heaven
integration is governed by HQ #286 / Heaven #161 / Tree #2046: Living Tree B first,
then justified C enhancements. No Mod is silently installed or advertised as
accepted by this profile. Future terminal-native adaptations are outside #196.

Statusline visibility is independently configurable: `SKILL_HEAVEN_STATUS=off`
for Pi; Claude's console `status: off` option. Its persistent contribution never
exceeds one compact line, even under the legacy statusline `full` option.
Command-backed consoles add no persistent statusline. Launchers remain optional.

## One source of truth

Everything below is derived from one table, `HARNESS_PATHS` in `packages/status/src/compat.ts`:

```text
HARNESS_PATHS ──► install plans (packages/status/src/install-plan.ts)
                    ├─ install-agent-plugin.sh / .ps1     (scripts/install-profile.mjs, generated bundle)
                    ├─ /start                              (site: the exact commands for harness × profile)
                    ├─ console Trust                       (what Core + Console installed, what it reads and writes)
                    ├─ the /console showcase               (per-surface native · degraded · unsupported)
                    └─ docs + tests                        (test/install-profiles.test.ts holds them equal)
```

No installer, page or doc spells a registration command of its own. A drift test fails the build if one
does.

## The invariants

1. **Core + Console = Core + one piece.** The console is always a *separately registrable and removable* piece. A
   harness whose console cannot be registered that way is **blocked**: the installer says so and stops. It
   never falls back to Core and calls it Core + Console.
2. **Core never depends on the console. The console depends on Core.** Core works with the console absent,
   disabled or removed.
3. **Switching touches only the console.** Core → Core + Console adds the console piece. Core + Console → Core removes it
   (on Claude Code: turns it off and leaves it installed, to keep its options).
   Neither re-registers or removes Core.
4. **No surprise Core + Console.** With no `--profile` and no terminal to ask on, the profile is **Core**. A re-run
   without `--profile` keeps the profile the last run recorded.
5. **No silent host mutation.** Staging never installs a harness binary or edits
   host settings. It prints each client's canonical registration commands;
   explicit `--register` runs exactly those host-owned commands. The host records
   only the selected packages; unrelated settings must be preserved.
6. **Fail closed.** If a required Core + Console piece cannot be registered safely, the install stops and says why.
7. **The console observes; it never governs.** It cannot submit a prompt,
   independently retrieve, widen a permission or write shared runtime state.
   Pi/Hermes Lens draft a handoff only. Claude's explicitly requested preview uses
   the supported host tool path; other command-backed previews are model-mediated
   through the normal Core tool. Buttons prefill; the person submits.

## Transitions

| From → To | What changes | What does not |
|---|---|---|
| none → Core | Core's register steps. | No console file or registration exists. |
| none → Core + Console | Core's register steps, then the console's. | |
| Core → Core + Console | The console's register steps only. | Core is untouched. |
| Core + Console → Core | The console's remove steps only. Claude Code: `plugin disable`, because `uninstall` deletes the console's options. The console stays installed, turned off; `claude plugin uninstall skill-heaven-console@gaia-skill-heaven` removes it. | Core keeps working. |
| Core → Core, Core + Console → Core + Console (re-run) | Update steps; idempotent. | Nothing is added or removed. |
| Core + Console → none | The console's remove steps, then Core's, then the marketplace entry. | Launchers are not touched. |
| Core → none | Core's remove steps (and a turned-off Claude console), then the marketplace entry. | Launchers are not touched. |

**Re-runs keep options.** On Claude Code an update is `plugin marketplace update` + `plugin install`
(puts a missing plugin back) + `plugin update`, never `uninstall`. Its local marketplace is read in place from the staged folder, so new bytes load
with or without a new version string (probed on three versions).

**Uninstall and the marketplace (Claude Code, Codex).** The uninstall removes the
`gaia-skill-heaven` entry only when it reads from this install's folder. An entry pointing elsewhere
stays. If the host cannot list its marketplaces or plugins, the folder is kept and the error says why.
If another `@gaia-skill-heaven` plugin is still installed from the entry, the folder is kept too,
unless there is an earlier source to point the entry back to.

**If you registered over your own git marketplace (Claude Code).** Registration points the
`gaia-skill-heaven` entry at the install folder, and the plugin you had from your marketplace is then
served from there. Uninstalling removes that plugin with the rest. Only the marketplace source (with
its `#ref` or `@ref`) comes back; reinstall the plugin from it yourself.

**Unfinished operations.** A re-run finishes what the previous installer left on Claude Code. An
unrecognised checkpoint is refused, and the message prints the uninstall command.
`install-agent-plugin.sh --uninstall --register` (or `-Uninstall -Register`) also takes an unfinished
operation. It fetches a newer uninstaller when the installed one is older or an operation is
unfinished, and uses the installed one when it cannot, or when the download is not newer.
An operation left unfinished by an installer older than 0.1.4 needs that download, so it needs `curl`,
`tar`, `mktemp` and Node 22 or newer.

**When a removal cannot be confirmed.** pi, grok, hermes and agy give the installer no plugin query,
so a failed removal (including one for a plugin you already removed) is unconfirmed: the folder is
deleted, the manual command is printed and the uninstall exits 1. The plugin may stay active until
you run that command. On Claude Code and Codex the
installer asks the host; if the plugin is still listed, or the host cannot answer, the folder is kept
and the uninstall exits 1 so it can be re-run.

Windows: the PowerShell installer shares the same plan data. Native Windows runtime evidence is tracked
separately in #94 and is **not** claimed here.
