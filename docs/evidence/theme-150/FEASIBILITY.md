# FEASIBILITY: theme switching on an armed rung (#150)

**Date:** 2026-11-27 · **Harness:** Claude Code **2.1.332** (`claude --version`) · **Type:** desk
spike, research only. This note authorizes nothing. No mod, theme, hook or launcher code ships with it.

**Recommendation: NO-GO for #150 as written.** As written, #150 means: in the terminal, while a
session runs, switch theme when Heaven, Hell or Ultra is armed, restore the earlier theme, and leave
user settings alone. Claude Code documents no way to do all of that at once. Two narrower routes
are documented and could be reopened as separate, probe-gated issues (§4). Neither was tested in a
live session for this note.

## 1. Question and scope

Can a hook, a skill or a supported API change the active Claude Code theme in a session that is
already running, with no restart and no second session? Can the earlier theme be restored reliably?
Can it be opt-in and leave user settings as they were? How would Heaven, Hell and Ultra map to
distinct looks?

Excluded by the brief and by P3: undocumented terminal escape codes, edits to live user config,
and persistent background processes.

## 2. Evidence

The **Kind** column separates three things. *Documented* means official docs or the API types that
ship with 2.1.332. *Static* means `claude plugin validate` on 2.1.332 against a throwaway scratch
plugin, run outside the repo with a fresh `CLAUDE_CONFIG_DIR`. *Not verified* means nothing here
checked it.

| # | Capability | Status | Kind | Source |
|---|---|---|---|---|
| E1 | A plugin can ship terminal color themes as `themes/<slug>.json` (`name`, `base`, `overrides`). They appear in `/theme`. Plugin themes are read-only. | **Supported** | Documented + static | [Plugin components → Themes](https://code.claude.com/docs/en/plugins/components#themes-and-output-styles). Manifest key is `experimental.themes`, so the shape may still change. Static check: validate listed `Provides: themes: sh-theme-probe:hell`. |
| E2 | Which theme is active is the `theme` setting. A plugin theme's value is `custom:<plugin-name>:<slug>`. The setting can live in any settings file. | **Supported** | Documented | [Settings reference → `theme`](https://code.claude.com/docs/en/settings-reference#theme) |
| E3 | Changing the theme while a session runs in the terminal: the person uses `/theme` or `/config`. A mod can call `$.config.set({ key: "theme", value })`, which changes the row "as if the person did in the menu" and resolves once the value is written. That is a **persistent write to the user's setting**. | **Supported, but it mutates user state** | Documented (types) + static | `$.config.set` in the 2.1.332 API types. The `config.set` example in the types is literally `{ key: "theme" }`. Validate resolved `$.config.list` and `$.config.set`. |
| E4 | A mod can set a session-only look with `$.theme.set({ colors, backdrop, style, sound })`. The look is display-only, nothing is persisted, `--resume` does not bring it back, and it goes away when the plugin unloads. | **Supported on desktop and mobile only.** "The terminal and editors draw no look." | Documented (bundled authoring guide + types) + static | `$.theme.set` / `ThemeResult` in the 2.1.332 types. Validate resolved `$.theme.set`. In the terminal it answers `isDrawn: false` with a reason. |
| E5 | Restoring a look set with `$.theme.set`: the only call is `$.theme.clear()`. It clears **whichever theme is set, from any plugin**. There is one session theme and no stack. The types warn against calling it except when the person asks. | **Partial** | Documented (types) | `$.theme.clear` doc comment |
| E6 | Restoring a terminal theme after E3 means writing the old value back. That is a second write, and it never happens if the session crashes or is killed. | **Unreliable by construction** | Inference from E3 | — |
| E7 | Claude Code watches `~/.claude/themes/` and reloads a theme file when it changes, so a running session picks up the edit. | Documented, **excluded** | Documented | [Terminal config → custom theme](https://code.claude.com/docs/en/terminal-config#create-a-custom-theme). Using this means writing to user-global `~/.claude`, which P3 forbids. |
| E8 | Setting the theme at launch through claude-zero's existing session `--settings` file. `theme` can live in any settings file, so this would not touch `~/.claude`. | **Not verified** | Inference from E2 + `launcher.ts` | Still open: does a flag-settings `theme` win in the TUI? What does `/theme` write during such a session? Does `--setting-sources ''` change which theme you see? Also, `--level` takes only `zero · low · med` (plus `native`, an alias of `med`), so B can never show Hell or Ultra. |
| E9 | A command hook (`hooks.json`) or a skill changing the theme | **Not supported.** No documented hook output or skill field sets the theme. | Documented by absence | Hooks reference, plugin components |

The scratch plugin was a manifest, one theme file and one `command.run` module calling
`$.config.list`, `$.config.set` and `$.theme.set`. It was never installed or loaded. The repo, the
mods folder and the real `~/.claude` were not touched. Validate said `√ Validation passed with
warnings`; the warnings were author, README, license and icon. A static check shows the calls
resolve on this build. It does **not** show anything drawn on screen.

## 3. Answers

- **Change the theme in a running session?** In the terminal, only by writing the persistent
  `theme` setting (E3). On desktop and mobile, a session-only look is supported (E4). A command
  hook or a skill cannot do it (E9).
- **Without a restart or a second session?** Yes for E3 (terminal, but it persists) and E4 (desktop and mobile only; it draws nothing in the terminal). E8 works only at launch, and from the code it reaches only `zero` and `med`/`native` (§4 B).
- **Restore reliably?** Not in the terminal (E6). On desktop and mobile, `clear()` restores the
  app's own look, but it also wipes any other plugin's look (E5).
- **Opt-in without changing user settings unexpectedly?** E3 changes user settings by definition,
  so it fails P3 even when opt-in. E4 writes nothing. E8 would write nothing, but it is unverified.
- **Distinct visual states?** Yes on any surface that draws them (§4).

## 4. Minimal design, if a later issue reopens this

These two routes stay within P3. Each needs its own live probe before anything ships (M0).

**A: desktop and mobile look, set mid-session (E4).** Add this to the opt-in `skill-heaven-console`
mod. The console already reads rung selection in its `prompt.submit` observer, through
`selectionFromCommand` in `hooks/register.tsx`. Its `command.run` hooks are only for `heaven` and
`lens`, so the look would hang off the `prompt.submit` observer. `/clear` does not reach that
observer: it arrives as a session event with `reason === 'clear'`, so that hook is the second place
that needs the restore logic. Gate it behind a new
`userConfig` option, `themed_rungs`, default `off`, so the console's dormant-until-used rule still
holds. When a rung command is observed, call `$.theme.set` with one look per band. Take the hues from
`ROLE_COLORS` in `packages/status/src/tokens.ts`, which reaches the console through the generated
`hooks/status-model.mjs`, so there is one palette:

| Band | Rung(s) | Hue | Look |
|---|---|---|---|
| Zero | `zero` | `#5fc2d6` | no theme set; the app's own look |
| Heaven | `low · med` | `#6f96d8` | cool, converging |
| Hell | `high · xhigh · max` | `#e094c8` | warm, exploring |
| Ultra | `ultra` | TBD | Ultra picks a rung on the one line, gap by gap. Recoloring the session to follow that pick is blocked: the Ultra controller is not built, so there is no pick to follow. The existing Ultra token `#d9b25c` cannot be used as is: it sits very close to the `amber` PROVISIONAL marker `#e0b45c`, and both collapse to ansi256 179 / ansi16 33, so on desktop and mobile the two would be hard to tell apart. Pick a hue that stays visibly distinct from amber. |

- **Restore.** Call `$.theme.clear()` only on the person's own command that
  `selectionFromCommand` reads as rung `zero` (plain or plugin-qualified `/skill-zero`, with or
  without arguments) or on `/clear`, and only while the look this mod set is still the one showing. Never call it at
  `session.start` or on reload (E5). Turning the option off stops future sets. **Open probe
  question:** the API names no reader for who set the current look, and a flag the mod keeps for
  itself goes stale once another mod sets a look. The probe must show whether a `theme.set` hook
  sees other plugins' sets. If it does not, A must never call `clear()` and should leave the look
  in place until the session ends.
- **Failure.** `isDrawn: false` (terminal or editor) or a thrown error means: show nothing, retry
  nothing, and leave the rung exactly as it was. A look is cosmetic, never a gate. The bracketed rung
  word, and color plus glyph, stay the carriers of meaning.

**B: terminal theme at launch (E8, unverified).** claude-zero already writes a session-scoped
`--settings` file. Behind an explicit flag (e.g. `--themed`, off by default), it would add
`"theme": "custom:<plugin>:<slug>"` from a plugin-shipped `themes/` file, with the `--level` rung
picking the slug. Restoring is free: the next launch without the flag uses the user's own
setting (except that restoration on non-native launches with `--setting-sources ''` is unverified; see probe question 3). The theme is fixed for the session, so a mid-session rung change does not recolor.
**B cannot show Hell or Ultra.** `--level` accepts only the boot postures `zero · low · med`
(plus `native`, an alias of `med`). `high · xhigh · max · ultra` exit 2 as "a live summon rung,
not a boot posture" (`packages/claude-zero/src/cli.ts`). **It cannot show Heaven's `low` either:**
a curated launch runs `--setting-sources ''` and mounts only `$SESSION/heaven-set` via
`--plugin-dir`, so the door plugin that would ship the theme is never loaded
(`CURATED_DOOR_ABSENCE_NOTE` in `packages/claude-zero/src/launcher.ts`). From the code, B could reach
only `zero` (product-floor mounts the door, but only when the door directory is on disk, as in an
`install.sh` install; a bare `npm i claude-zero` compiles doorless) and `med`/`native` (only if the user installed the
plugin; that path passes the session `--settings` file too). So B could potentially theme Heaven at launch at `med` (subject to the live probe), but it cannot reach `low`, Hell, or Ultra and cannot follow mid-session rung changes, so it still does not satisfy `#150` as scoped. Before any code, probe these on a pinned version:
(1) a flag-settings `theme` wins over the user's own `theme` in the TUI; (2) `~/.claude/settings.json`
stays byte-identical; (3) what `--setting-sources ''` does to the theme the person sees at `zero`;
(4) what a `custom:<plugin>:<slug>` value does when that plugin is not mounted (curated `low`, or no
door on disk): fails, falls back, or errors.

## 5. Risks

- **Experimental surfaces.** `experimental.themes` and the Mods API, which the console README calls
  "early-access", can change between releases. Re-verify on every Claude Code upgrade, as for
  `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS`.
- **One session theme.** A `clear()` from us wipes the user's own look mod. A `set()` from us
  replaces it.
- **Desktop painting has not been probed** for the console at all (console README).
- **Overclaiming.** A colored session could read as "Hell is doing something". It must not suggest
  enforcement, stamp-gated routing or a working Ultra controller (N13).

## 6. Non-goals

These are out of scope: persisting a theme to `~/.claude/settings.json` or `~/.claude/themes/`;
`$.config.set("theme")`; OSC or other terminal-palette escape codes; daemons or monitors that watch
rung state; an install-time prompt that turns themes on by default; changing rung semantics; and
following the Ultra controller before it exists.

## 7. Recommendation

**NO-GO for #150 as written.** In the terminal, the only documented mid-session switch persists the
user's setting and cannot be restored safely (E3, E6). That conflicts with P3. The issue's
"install custom themes during setup and switch into them" shape needs that same write.

If the owner wants to pursue it, **A** (desktop/mobile console look) is the only route that can show
Hell and Ultra, and only as a P4 probe. **B** (launch-time terminal theme) could potentially theme Heaven at launch at `med` when the plugin is installed (subject to the live probe) alongside `zero`, but cannot reach `low`, Hell, or Ultra and cannot follow mid-session rung changes, so it still falls outside `#150`'s scoped mid-session goal. Each is GO only after its live probe
passes on a pinned version.
