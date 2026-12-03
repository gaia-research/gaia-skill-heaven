# Reuse audit: claude-zero-bench

Date: 2026-12-03 · Claude Code 2.1.335 · base `2d8530f`

This audit answers four questions:

1. What existed before this package?
2. Why did Fable's arbor-lab build its own launch path?
3. What does claude-zero-bench reuse?
4. Why did anything new have to be written?

## What existed

| Component | What it is | Research launcher? |
|---|---|---|
| `packages/core` (`skill-zero`) `compile()` | Probed, ruled launch routes per harness and posture. For Claude Code: `floor` (T9b, doorless placebo-of-record), `curated` (KC4 `--setting-sources ''` + `--plugin-dir heaven-set`), `product-floor` (F7/P8). Also `materialize()` (fsPlan), `resolveSkill()` and `doseSummary()` | A route compiler, not a launcher. It spawns in the operator's environment, with no trial envelope, receipt, inventory verification or confinement |
| `packages/claude-zero` | The customer door (`claude-zero`): product launch, door plugin and `resolveDoorMcpConfig()` for the bundled summon MCP server. Installed for customers at `~/.local/share/gaia-skill-heaven` | No. A product for people. It runs with the operator's HOME, config, keychain and network, and adding research instrumentation to it is out of bounds |
| `packages/core/skills/herdr-benchmark-pane` | Operator recipe: one Herdr pane per arm, `--print` composition comparisons, `agent start` sessions | No. Each arm ran bare `claude`/`claude-zero` in the operator's environment |
| Fable's arbor-lab (`research-lab`, `scripts/arbor-lab`) | Python research harness: protocols, freezes, trials, gates and analysis | It built its own launch path (below) |

## Why arbor-lab built its own

When arbor-lab started, nothing in Skill Heaven produced an isolated, verified Claude Code
trial. Its launch path:

- **Admitted skills** through `--setting-sources project` plus `ws/.claude/skills`. That is the
  T9 route, which core marks superseded by KC4: naming `project` keeps project scope live.
- **Kept the real HOME and the operator's `CLAUDE_CONFIG_DIR`.** That is the only way the
  subscription login worked without a broker.
- **Built an env allowlist and set** `CLAUDE_CODE_DISABLE_CLAUDE_MDS` / `AUTO_MEMORY`.
- **Ran Bash unconfined.** Its own README lists the consequences:
  - real HOME readable (`~/.ssh` included);
  - keychain readable;
  - open network;
  - sibling trials readable.

It was the right call at the time, because no launcher existed. Its own README does not count
the results as B5 evidence.

Since `693c4c5` / `dcec6e5`, on branch `research/arbor-bench-integration`, arbor-lab launches
through claude-zero-bench instead.

## What claude-zero-bench reuses (by import, unchanged)

- **`compile()` from core, for every route.** The launcher never re-derives a route. It adds
  only research-launch passthrough:
  - stream-json, `--max-turns`, `--no-session-persistence`;
  - `--tools`, plus an approved permission variant;
  - the session-only `--settings` on curated, which disables the builtin plugins.

  It refuses any env name a route sets that it has not reviewed.
- **The route-matched placebo uses core's curated route unchanged.** Core requires ≥1 skill, so
  the launcher passes a sentinel and strips its `copyDir`. It then asserts the sentinel appears
  nowhere in the result. Core is not modified.
- `materialize()`, `resolveSkill()` and `doseSummary()` from core.
- `resolveDoorMcpConfig()` from `claude-zero`, for a `product-floor` arm that mounts the door.
  It is loaded by dynamic import, with no change to the door.
- The founder rulings encoded in core's notes (T9b, KC4, P7/P8, B2), applied as written.

## What is new, and why

None of the existing components did any of the following, and research evidence needs all of
them:

1. **Trial envelope.** An opaque disposable directory with a fresh HOME, CLAUDE_CONFIG_DIR,
   TMPDIR and CLAUDE_CODE_TMPDIR, and git/gh hardening. The seed is copied and re-hashed.
2. **Auth broker.** The existing subscription login is read once from the keychain and passed
   on fd 3, never through env, argv or disk. Without this, a fresh config dir has no login.
3. **OS confinement.** A whole-process-tree Seatbelt profile plus an allowlisting proxy. Without
   it, any Bash the agent runs can read the operator's full OAuth credential (probed, see
   `qualification/PROBES.md`).
4. **Fail-closed inventory.** The session's own `system:init` is checked against what the arm
   admits, with named residuals. Contamination kills the process group at init.
5. **Launch receipt.** Hashes of every input, the binary, argv (prompt redacted), env names, the
   checks, the inventory, network events, a credential-residue scan and a contrast key.
   `verify-receipt` and `contrast` read it.
6. **An installed executable** built from a committed SHA, recorded in every receipt.

These are research-only concerns. Putting them into `claude-zero` would add research
instrumentation to customer sessions, so they live in their own package.
