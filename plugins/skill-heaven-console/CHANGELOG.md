# Changelog — skill-heaven-console

All notable changes to the Claude Code Console plugin (`plugins/skill-heaven-console`) are recorded here.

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
