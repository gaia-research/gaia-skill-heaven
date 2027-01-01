# Changelog — skill-heaven-console

All notable changes to the Claude Code Console plugin (`plugins/skill-heaven-console`) are recorded here.

## [Unreleased]

## [0.1.17] — 2027-01-01

### Changed
- Reports Skill Heaven 0.1.18 in its compatibility details. No change in behaviour.

## [0.1.16] — 2026-12-26

### Added
- A running Ultra campaign shows in the console: its direction in the status entry, and its state, approved rung and progress in inspected Scope. The console reads the `campaign` tool's replies; it reads no file (#308).

### Fixed
- A mode command with a request after it (`/skill-ultra review this PR`, `/skill-hell max audit the login flow`) is noticed. The request is not kept (#448).

### Changed
- Reports Skill Heaven 0.1.17 in its compatibility details.

## [0.1.15] — 2026-12-25

### Changed
- Reports Skill Heaven 0.1.16 in its compatibility details. No change in behaviour.

## [0.1.14] — 2026-12-25

### Changed
- Reports Skill Heaven 0.1.15 in its compatibility details. No change in behaviour.

## [0.1.13] — 2026-12-25

### Changed
- Reports Skill Heaven 0.1.14 in its compatibility details. No change in behaviour.

## [0.1.12] — 2026-12-25

### Changed
- Reports Skill Heaven 0.1.13 in its compatibility details. No change in behaviour.

## [0.1.11] — 2026-12-25

### Changed
- Reports Skill Heaven 0.1.12 in its compatibility details. No change in behaviour.

## [0.1.10] — 2026-12-25

### Changed
- Reports Skill Heaven 0.1.11 in its compatibility details. No change in behaviour.

## [0.1.9] — 2026-12-24

### Changed
- Reports Skill Heaven 0.1.10 in its compatibility details. No change in behaviour.

## [0.1.8] — 2026-12-24

### Changed
- Reports Skill Heaven 0.1.9 in its compatibility details. No change in behaviour.
- The Hermes console (0.1.7) starts Node.js by its full path, and says so when Node.js is not on PATH.

## [0.1.7] — 2026-12-24

### Changed
- Reports Skill Heaven 0.1.8 in its compatibility details. No change in behaviour.

## [0.1.6] — 2026-12-24

### Changed
- Reports Skill Heaven 0.1.7 in its compatibility details. No change in behaviour.

## [0.1.5] — 2026-12-23

### Fixed
- Hints name commands the way Claude Code accepts them (`/skill-heaven:summon`, not `/summon`).

### Changed
- Reports Skill Heaven 0.1.6 in its compatibility details.

## [0.1.4] — 2026-12-23

### Changed
- Reports Skill Heaven 0.1.5 in its compatibility details. No change in behaviour.

## [0.1.3] — 2026-12-23

### Changed
- `/skill-ultra` now reads "no campaign reported", not "controller unavailable". The console does not read a campaign's status yet.
- `resume|compact` hook: the campaign digest is one line and shows the direction (exploring, converging or on hold) once the plan is approved. The fixed note after it names the direction and the campaign op to carry on with, and appears for any live campaign. It replaces the 0.1.2 queue note, and still records nothing and grants no permission.

### Fixed
- `claude plugin validate --strict` passes (Claude Code 2.1.357).
- `resume|compact` hook on Windows: it accepts a session folder under a short (8.3) temp path.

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
