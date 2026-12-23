# Changelog — skill-heaven-console

All notable changes to the Claude Code Console plugin (`plugins/skill-heaven-console`) are recorded here.

## [0.1.3] — 2026-12-23

### Added
- A running campaign's direction (exploring, converging or on hold) in the compact status entry, the band and the pane.

### Changed
- `/skill-ultra` with no campaign now reads "no campaign reported", not "controller unavailable".
- `resume|compact` hook: the campaign digest is one line and shows the direction. The fixed note after it names the direction and the campaign op to carry on with, and appears for any live campaign. It replaces the 0.1.2 queue note, and still records nothing and grants no permission.
- Update steps shown for Claude Code no longer uninstall the plugin, so its stored options are kept. Going back to Core turns the console off instead of removing it.
- Update steps shown for Grok and Hermes are now ones that work on the probed versions (Grok 1.0.116, Hermes 1.0.8).

### Fixed
- `claude plugin validate --strict` passes (Claude Code 2.1.357).

## [0.1.2] — 2026-11-22

### Added
- `SessionStart` hook (`matcher: "resume|compact"`) running `scripts/campaign-context.mjs`.
  - Read-only: locates the current session's disposable root via U0b's `SKILL_SUMMON_SESSION` or `skill-summon-index-v1` checks (no directory scan, no writes, no `~/.claude` access).
  - Emits the L1 `[Campaign]` digest on stdout **only** when this session has a live campaign (`RECON`, `DECISIONS`, `EXECUTING`, `CONVERGENCE`), and emits nothing otherwise.
  - Ultra controller status remains provisioned until U9.
- Queue note (U7H, D-064): when the campaign is `EXECUTING` under an approved charter, the `resume|compact` hook prints a fixed `[Campaign queue]` note after the digest, separated by a blank line. It states the approval record from the verified trace (entry number, operator channel, attribution, multiplexed flag) and the queue units remaining, says the first campaign call when the agent continues is op `next` (after ToolSearch if the tool is deferred) and that the status above is current, and says the note records no decision, changes no charter and grants no permission. No note without a valid approval record; other live states get the digest only. (Design D2, D-066; D1's sentence that the person approved is replaced by the record.)

## [0.1.1] — 2026-11-04

### Added
- Opt-in `SessionStart` (`startup|clear`) context line (`scripts/session-context.mjs`, off by default via `session_context`).

## [0.1.0] — 2026-11-02

### Added
- Initial preview release: compact status entry, `/lens` band, and `/heaven` pane (`Session`, `Scope`, `Flow`, `Trust`) built on Claude Code's early-access Mods API.
