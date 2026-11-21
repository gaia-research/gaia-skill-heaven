# Changelog — skill-heaven-console

All notable changes to the Claude Code Console plugin (`plugins/skill-heaven-console`) are recorded here.

## [0.1.2] — 2026-11-22

### Added
- `SessionStart` hook (`matcher: "resume|compact"`) running `scripts/campaign-context.mjs`.
  - Read-only: locates the current session's disposable root via U0b's `SKILL_SUMMON_SESSION` or `skill-summon-index-v1` checks (no directory scan, no writes, no `~/.claude` access).
  - Emits the L1 `[Campaign]` digest on stdout **only** when this session has a live campaign (`RECON`, `DECISIONS`, `EXECUTING`, `CONVERGENCE`), and emits nothing otherwise.
  - Ultra controller status remains provisioned until U9.

## [0.1.1] — 2026-11-04

### Added
- Opt-in `SessionStart` (`startup|clear`) context line (`scripts/session-context.mjs`, off by default via `session_context`).

## [0.1.0] — 2026-11-02

### Added
- Initial preview release: compact status entry, `/lens` band, and `/heaven` pane (`Session`, `Scope`, `Flow`, `Trust`) built on Claude Code's early-access Mods API.
