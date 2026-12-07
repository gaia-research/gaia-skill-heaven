# claude-zero-bench

Claude Zero Bench is the canonical Claude Code **research** launcher. It runs one controlled
benchmark arm. For each arm it:

- creates an opaque, disposable trial with a fresh HOME, config and TMPDIR;
- composes the Skill Zero core route for the arm kind;
- confines the whole process tree;
- brokers the operator's existing subscription login without exposing it;
- checks the session's own `system:init` inventory and fails closed;
- writes a launch receipt.

It is not the `claude-zero` customer door. That door is for people using Skill Heaven, and this
launcher never changes it.

- Arm spec: [`schema/arm-spec.v1.schema.json`](schema/arm-spec.v1.schema.json) (`gaia.claude-zero-bench.arm-spec/v1`)
- Receipt: [`schema/launch-receipt.v2.schema.json`](schema/launch-receipt.v2.schema.json) (`gaia.claude-zero-bench.launch-receipt/v2`).
  v1 ([`schema/launch-receipt.v1.schema.json`](schema/launch-receipt.v1.schema.json)) is legacy: see [Receipt v2](#receipt-v2-what-changed-and-why).
- Why a new package: [`REUSE-AUDIT.md`](REUSE-AUDIT.md). Probe findings: [`qualification/PROBES.md`](qualification/PROBES.md)

## Commands

```
claude-zero-bench plan        --spec arm.json   compile only: nothing created, spawned or authenticated
claude-zero-bench probe       --spec arm.json   full envelope, killed at system:init (inventory check, ~0 tokens)
claude-zero-bench run         --spec arm.json   one headless trial (stream-json)
claude-zero-bench interactive --spec arm.json   a live session (Herdr pane); a headless preflight verifies the inventory first
claude-zero-bench verify-receipt <receipt.json> [--ledger <path>] [--allow-missing-artifacts]
claude-zero-bench contrast <receipt.json>... [--allow-mixed-route] [--ledger <path>]
claude-zero-bench hash <dir>                    tree-v1 hash for skills[].sha256 / workspace.sha256 / door.sha256
claude-zero-bench --version                     version + the commit it was built from ("dirty" if not clean)
```

Launch options:

- `--claude-bin <path>`
- `--auth-token-file <0600 file>`
- `--operator-config-dir <dir>`: which existing login to use. Resolution order: this flag, then
  `$CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR`, then `$CLAUDE_CONFIG_DIR`, then `~/.claude`. The receipt
  records the dir and how it was chosen (`auth.operatorConfigDir`, `auth.operatorConfigDirSource`).
  **Herdr panes do not inherit `CLAUDE_CONFIG_DIR`**: pass the flag (see [Auth](#auth)).
- `--receipt-out <path>`
- `--qualification-disable-static-checks`: qualification only. A launch made with it is always `invalid`.

Output and exit codes:

- stdout is one JSON line: `{status, exitCode, evidenceClass, receiptPath, streamPath, trialDir, cwd, refusal}`.
- Exit codes: `0` completed, `2` usage, `3` refused (also for a failed `verify-receipt` or `contrast`), `4` failed, `5` timeout.

## Interface for integrators (stable within a schema version)

**What the caller supplies.** The caller (the protocol) writes one arm spec per arm. The spec
names:

- the kind;
- the model, effort and approved permission posture;
- the explicit tool list and max turns;
- the prompt file and its sha256, optionally declared as a template plus a per-arm trigger (below);
- the workspace seed (a directory with `ws/`, plus optional `shimbin/` and siblings) and its tree hash;
- the admitted skills, as directories with tree hashes;
- the fixture and protocol hashes;
- an optional env and extra network hosts;
- an absolute `trialRoot`.

The seed doubles as the seed ID: its tree hash is recorded, and the caller decides how to
derive or name it.

**Seeds must be byte-deterministic.** `tree-v1` hashes every file's bytes, exec bit and
symlink target. A seed rebuilt per arm or repeat with embedded timestamps hashes differently,
and then the contrast keys of otherwise identical arms will not match. A `.git` directory with
fresh commit dates is the common case. Build the seed once and copy it, or pin every date.

**Prompts that vary by arm (template + trigger).** A protocol whose arms carry a
pre-registered trigger sentence declares the prompt as a template with one slot:

```json
"prompt": {
  "file": "/abs/arm-prompt.txt", "sha256": "<full prompt>",
  "template": { "file": "/abs/template.txt", "sha256": "<template>", "placeholder": "{{TRIGGER}}" },
  "trigger":  { "file": "/abs/trigger.txt",  "sha256": "<trigger>" }
}
```

How the launcher handles it:

- It verifies byte for byte that `file` equals the template with the placeholder replaced by
  the trigger. The trigger is empty when absent, which is typically the placebo's case.
- The placeholder must occur exactly once. Any other difference is refused
  (`PROMPT_COMPOSITION_MISMATCH`).
- The receipt records `inputs.prompt.sha256` (the full prompt actually sent), plus
  `templateSha256` and `triggerSha256`.
- The contrast key uses `promptTemplateSha256` instead of the full prompt hash.
- `contrast` then reports `promptVariesByArm: true`, with each arm's `triggerSha256`, and
  prints a warning naming the template.

This is fail-closed by default:

- Arms without a template still key on the full prompt.
- A templated arm against an untemplated one is refused.
- Two different templates are refused.

**What the launcher does.** It creates `<trialRoot>/<random 12 hex>/`. The name never encodes
the arm. It then verifies everything, launches, and writes the receipt to
`<trialRoot>/<id>.out/receipt.json`. That location sits outside the confined dir, so the agent
cannot read or alter it.

**Names arbor-lab depends on.** These are never renamed (arm spec v1, receipt v2):

| Name | Where | Meaning |
|---|---|---|
| `private-tmp` | `isolation.checks[].id` | TMPDIR / CLAUDE_CODE_TMPDIR inside the trial (`met` when confined and the self-test measured `/private/tmp` and `/private/var/tmp` unreadable) |
| `stream`, `stderr` | `artifacts.<name>` `{path, sha256, bytes}` | the harness's stream-json stdout and its stderr |
| `heaven-set:<id>` | `inventory.observed.skills`, `inputs.skills[].listingName`, Skill tool `input.skill` | the listing name of every admitted skill (plugin `heaven-set`) |
| `maskedByConfinement` | `isolation.contamination[]` (ancestor items) | true = the path is unreadable under the active confinement, so it cannot load |
| `arm.route` | receipt | `floor` \| `curated` \| `product-floor` |
| `arm.placeboVariant` | receipt | `doorless-floor-of-record` \| `route-matched` \| null |
| `contrast.keySha256` | receipt | equal keys = comparable arms |
| `evidenceClass` | receipt v2 | `invalid` \| `smoke` (no other value) |
| `b5.status` | receipt v2 | always `not-established` |
| `seal.sealSha256` | receipt v2 | the receipt's ledger seal (`verify-receipt`) |
| `inputs.prompt.templateSha256` / `triggerSha256` | receipt, when the spec declares `prompt.template` | template (keyed) and the arm's trigger (reported, not keyed); `contrast.key.promptTemplateSha256` replaces `promptSha256` (null) |
| `promptVariesByArm` | `contrast` output | true = the prompts differ only in the declared, verified triggers |

The other check IDs are listed in the receipt schema's `isolation.checks` description.

**Spec env is an allowlist.** `env` in an arm spec may only name the reviewed harness knobs
`BASH_MAX_OUTPUT_LENGTH`, `BASH_DEFAULT_TIMEOUT_MS`, `BASH_MAX_TIMEOUT_MS`,
`DISABLE_PROMPT_CACHING`, or protocol namespaces `FIXTURE_*`, `ARBOR_*`, `QUAL_*`, `FAKE_*`.
The allowlist decides first: anything else is `ENV_FORBIDDEN` with the reason "not on the
reviewed allowlist" (so `MAX_THINKING_TOKENS` is refused because nobody reviewed it, not because
it happens to contain `TOKEN`). The credential/envelope forbid-list then runs as a second guard
on allowlisted names (`FIXTURE_API_KEY` is still refused). `TASK_*` and `PROTOCOL_*` were removed
on 2026-12-04: Claude Code 2.1.335 itself reads names in those namespaces (`TASK_MAX_OUTPUT_LENGTH`
and others), so they were not inert. Re-check the namespaces against the binary's strings on a
harness update. Values are never recorded; their sha256s are
(`composition.specEnvValueSha256`) and are part of the contrast key, so arms differing only in an
env value do not contrast.

**Compatibility.** Within a major version a schema only gains optional fields. A required field
or a changed meaning bumps it: the receipt is now v2 (below); the arm spec is still v1 (the env
allowlist tightens what v1 accepts, it adds no field).

## Arm kinds, routes, and which placebo to use

| kind | route (core posture) | skills | analysisRole |
|---|---|---|---|
| `placebo` | `floor`: T9b, doorless (`--disable-slash-commands`, Skill tool removed) | 0 | placebo (placebo-of-record) |
| `route-matched-placebo` | `curated`: KC4 `--plugin-dir heaven-set`, mounted empty | 0 | placebo |
| `sham-skill` | `curated` | 1 (role sham) | control |
| `single-skill` / `skill-pair` / `ordered-composition` / `suite` | `curated` | 1 / 2 / ≥2 / ≥1 | treatment |
| `product-floor` | `product-floor`: F7/P8, door optional | 0 | product-comparison only; refused as a placebo (`PRODUCT_FLOOR_AS_PLACEBO`) |

**Skill-effect contrasts** (a skill arm against no skill) use `route-matched-placebo`. It shares
the skill arms' route, argv, env, `--settings` and residual surface. The only difference is the
admitted skill.

The doorless floor (`placebo`) differs from the curated route in more than the skill:

- it drops the Skill tool;
- it drops the whole slash-command surface;
- it lists a different residual set.

Contrasting a skill arm with it therefore confounds the skill with the route.

**Product-level comparisons** use `placebo`, the doorless floor. These compare the product floor
or a door against absolute zero. The doorless floor stays the B2/P8 placebo-of-record. It is a
real absolute zero, the reference that the product floor's control surface is measured from.

**Governance flag.** Using the route-matched placebo as the comparator for skill-effect
contrasts is this launcher's recommendation, made for the B2 confound reason above. If B2's
"own placebo" must always mean the doorless floor, that needs a founder ruling. The launcher
supports both and records which one was used.

**Enforcement.** A spec may assert `route`; a mismatch is refused (`ROUTE_MISMATCH`).
`claude-zero-bench contrast` refuses a set of receipts when any of these differ, naming each
differing field:

- route;
- launcher commit;
- harness binary hash or version;
- `--settings`;
- model, effort, permission posture or tools;
- max turns;
- prompt hash (the template hash when declared), seed, fixture or protocol hash;
- confinement status;
- network allowlist;
- spec env names;
- the residual surface (unadmitted skills, plugins, slash commands, agents, MCP servers and tools).

Mixed routes require `--allow-mixed-route`. They are for product-level comparisons only, and the
result is flagged.

## Residuals (Claude Code 2.1.335, probed 2026-12-03)

These are listed but not admitted. They are named in `inventory.allowlistedResiduals`. They are
identical across arms of one route: `contrast` enforces this through the residual surface. The
agent invoking one is flagged by the `residual-skill-not-invoked` check.

| Residual | floor | curated (all curated kinds) | product-floor | Note |
|---|---|---|---|---|
| skill `doctor` | — | yes | yes | P8 irreducible while slash commands exist |
| skill `design` | — | **varies** | **varies** | Artifact-type command, gated by the account's remote feature flags: listed when they load at session start, absent when they do not (observed absent with the network down). The inventory check tolerates it present or absent and nothing else changes (test `acceptance.test.ts` (c)). Survives `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`, `CLAUDE_CODE_DISABLE_ARTIFACT=1` and `enableArtifact:false` |
| skill `plugin-authoring` | — | **removed** | yes | Removed on curated by the session `--settings` (see below) |
| 5 builtin plugins (`cc-plugin-*`) | yes | **removed** | yes | On curated, one reappearing fails the launch closed |
| ~34 builtin slash commands | — | yes | yes | Enumerated. A new one fails closed |
| builtin agents (claude, Explore, general-purpose, Plan, statusline-setup) | yes | yes | yes | |

The curated-route `--settings` value is session-only and recorded as `composition.benchSettings`:

```
{"enabledPlugins":{"cc-plugin-agents-md@builtin":false,"cc-plugin-telemetry@builtin":false,"cc-plugin-privacy@builtin":false,"cc-plugin-plugin-authoring@builtin":false,"cc-plugin-verbs@builtin":false}}
```

It is not applied to the floor, because core's placebo-of-record composition stays as ruled. It
is not applied to the product floor either, because that must stay the product as shipped.

## Isolation: what is established and verified

There are two layers:

- **Harness composition**: what Claude Code is told (argv, env, config).
- **OS confinement**: what the whole process tree can actually do. A macOS Seatbelt profile via
  `/usr/bin/sandbox-exec`, **deny-by-default** since the 2026-12-03 hardening round: Apple's
  `system.sb` base plus an allowlist of what the harness was observed to need (exec from system
  and toolchain trees, the harness binary and the trial; data reads from those trees and the
  trial; writes only in the trial; network only to the launcher's loopback CONNECT proxy, which
  allowlists hosts), then explicit denies for preferences (cfprefsd, every domain), pasteboard,
  WindowServer and screen capture, Launch Services (`lsopen`), Apple Events, the keychain,
  Spotlight, TCC, DNS, POSIX shared memory/semaphores, the notification center (`notifyd`,
  whose `notify_set_state`/`notify_get_state` values are readable across arms; denied since
  2026-12-04, Claude Code runs without it) and every terminal device (`/dev/tty*`, `/dev/pty*`,
  `/dev/ptmx`). Headless `run`/`probe` legs also start in a new session with no tty on stdio,
  so they have no controlling terminal; `interactive` gets back exactly its own session's tty
  (and `/dev/tty`), recorded as `isolation.osConfinement.terminals`. Harness-meaningful names (`.claude*`,
  `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `.mcp.json`, any case) under `ws/` can be neither
  written nor read.

Claude Code's own Bash sandbox cannot nest inside a Seatbelt profile (`sandbox_apply` EPERM),
so the outer profile covers the whole tree instead.

**Measured, per launch.** Before the harness starts (and before it gets the token's pipe), the
launcher runs a self-test under the same profile in the same trial: 18 probes (operator HOME
read and write, `/private/tmp`, `/private/var/tmp`, sibling trials, `security`, `defaults`,
`pbpaste`, `screencapture`, `launchctl`, direct TCP, a case-variant `ws/.Claude` write, a trial
write and the proxy (both must stay open), the operator's preference key lists via
CoreFoundation, POSIX shm creation, opening another session's `/dev/ttys*` read-write, and a
notifyd state value set in one process and read back from another). Any leak refuses the launch
(`CONFINEMENT_SELFTEST_FAILED`); the probes and `isolation.confinement.verdict`
(`verified` | `partial`) are in the receipt. A check says `met` only when it is measured;
claims the profile bounds but nothing observes are `asserted`.

The status column assumes `confinement: required`, the default. With `disclosed-none`, every
os-confinement row is `not-met`.

| Requirement (brief §4; version pin replaced by the "dont pin" ruling) | Check id | Status | How |
|---|---|---|---|
| Disposable trial directory, opaque name | `disposable-trial-dir` | met | launcher |
| Fresh harness config, no operator config | `fresh-harness-config` | met | launcher; **not met (invalid)** if the account delivers non-empty remote managed settings (hashed in `harness.accountDelivered`, keyed in the contrast) |
| Harness identity | `harness-identity` | met | codesign, team `Q6L2SF6YDW`, before auth; otherwise refused |
| Harness version recorded (not pinned) | `harness-version-recorded` | met | version, binary sha256, codesign; init version must equal `--version` |
| Explicit model, effort, permission, tools | `explicit-model-effort-permission` | met | argv |
| No unintended skills, hooks, plugins, MCP servers or instructions | `no-unintended-skills-hooks-plugins-mcp-instructions` | met with residual | `system:init` + case-folded static scans; named residuals above |
| Trial still clean after the run | `workspace-clean-after-run` | measured per run | case-folded post-run rescan of the whole trial: harness-meaningful names in `ws/`, `home/` and `tmp/` at any depth, and the names the harness loads from `cfg/` (`skills`, `agents`, `commands`, `output-styles`, `hooks`, `rules`, `CLAUDE.md`, `settings*.json`, `.mcp.json`); a hit makes the launch `invalid`. `cfg/`'s harness-written state (`.claude.json`, sessions, plugins cache, policy and remote settings) is not content-scanned |
| Nothing the trial started outlives it | `no-surviving-processes` | measured per run | before the receipt is written, processes carrying confirmed marks of this trial (`sandbox-profile`, `env-marker`, or `child-lineage`, never launcher ancestors) are SIGKILLed, then the sweep repeats. Processes with only ambiguous marks (`trial-path` or `open-file` alone) are reported in `ambiguous` without killing. `met-with-residual` when confirmed processes were killed (`isolation.processSweep`), `not-met` (launch `invalid`) if confirmed survivors, ambiguous matches, or (when confined / on macOS) enumeration errors remain |
| Residual skills never used | `residual-skill-not-invoked` | measured per `run` (`not-checked` on `interactive`) | stream (`run` only; `interactive` has no stream-json output and cannot enter `contrast`) |
| No inherited history or memory | `no-inherited-history` | met | fresh config, `--no-session-persistence` |
| Admitted dependencies explicit and hashed | `admitted-dependencies-explicit` | met | tree hashes, re-hashed after copy |
| Private TMPDIR | `private-tmp` | met | self-test: `/private/tmp`, `/private/var/tmp` unreadable |
| Controlled environment | `controlled-env` | met with residual | the harness injects its own `CLAUDE_CODE_MESSAGING_TOKEN` into Bash children; git hooks forced off (`GIT_CONFIG_COUNT`: `core.hooksPath=/dev/null`, `core.fsmonitor=false`) |
| Subscription auth without credential exposure | `subscription-auth-without-exposure` | met with residual | token on fd 3; keychain unreachable (self-test). **Not met unconfined** |
| Filesystem restriction | `filesystem-restriction` | met with residual | self-test; metadata visible everywhere, system/toolchain trees readable |
| Network restriction | `network-restriction` | met with residual | self-test; allowlisted hosts reachable by any process in the tree |
| Execution restriction | `execution-restriction` | met with residual | exec **allowlist** (system/toolchain trees, harness, trial; never HOME) minus host-reaching tools by literal and real path; self-test. Other allowlisted binaries (curl, python3, git) run under the same rules |
| Operator services (clipboard, screen, preferences, Launch Services, Apple Events, notifyd, terminals) | `operator-services` | met with residual | denied operations, mach services and tty devices; self-test probes pasteboard, screen capture, preferences, another session's tty, notifyd state. Other services in `system.sb` remain; `interactive` keeps its own terminal |
| No host mutation | `no-host-mutation` | **asserted** | bounded by the profile and self-tested on representative channels; the agent's own actions are not traced |
| Cross-arm isolation (concurrent arms) | `cross-arm-isolation` | **asserted** | trial-only file access, preferences, POSIX IPC, notifyd and terminals denied, self-tested; concurrent arms still share one kernel and login session (see [open channels](#open-channels-this-launcher-does-not-close)) |
| Launcher provenance | `launcher-commit-clean` | met for installed releases | a dirty or unknown launcher makes the launch `invalid` |
| **B5: clean sandboxed installs** | — | **not established** | see [B5](#b5-what-this-backend-cannot-establish) |

### Open channels this launcher does not close

Everything the 948a54d qualification and the 7de342d acceptance verifier observed open, and that
is still open (each also in the receipt's check residuals or `b5.reason`):

- **File metadata everywhere**: `stat` of any path (existence and size of `~/.ssh/id_ed25519`,
  `~/.zshrc`; another arm's files) works, and so does listing `/dev` (which terminal and pty
  device nodes exist); data reads outside the allowlist do not, and no tty or pty can be opened.
- **System and toolchain trees readable**, and the harness binary itself.
- **Allowlisted hosts from any process in the tree**: `api.anthropic.com` (and any
  `network.extraHosts`) is reachable from the agent's Bash through the proxy (a direct `curl`
  got a 401: reachable, not authenticated).
- **`CLAUDE_CODE_MESSAGING_TOKEN`**: Claude Code injects its own token into Bash children; the
  launcher does not set or see it.
- **The base `system.sb` services** (logging, directory services and the other per-user services
  Apple's base profile allows) beyond the named denies.
- **Shared kernel and login session**: timing and load, and the process table to the extent
  `system.sb` exposes it, are covert channels between concurrent arms.
- **The arm's own trial HOME**: the agent can write there (e.g. `home/.claude/CLAUDE.md`); the
  session does not read it after start, and the post-run scan now makes such a run `invalid`.
- **`cfg/` harness-written state** is not content-scanned (only the names the harness loads).
- **Interactive only**: the agent can read and write its own session's terminal, which is the
  operator's pane (by design; other terminals are denied).
- **Process sweep**: unconfined (`confinement: disclosed-none`), a process that clears its
  environment, leaves the trial cwd, closes every trial file and has no trial path in argv is not
  found. Confined, the sandbox mark does not depend on anything the process controls.
- **The account's remote settings and policy limits** arrive in every session (hashed, gated).
- **The ledger** is the operator's own file (see [Receipt sealing](#receipt-sealing)).

The qualifier's battery, re-run against this launcher, is in
[`qualification/PROBES.md`](qualification/PROBES.md#hardening-round-2026-12-03).

## Receipt v2: what changed and why

The independent adversarial qualification of release 948a54d found that v1 receipts overstated
isolation (`sandboxed-candidate` on runs whose host-mutation and cross-arm channels were open).
v2 changes the meaning, so the schema version is bumped:

- `evidenceClass` is `invalid` | `smoke`. `sandboxed-candidate` is gone: **`smoke` is the top
  class on this backend.** `invalid` covers refused/failed/timeout, qualification runs,
  inventory mismatch, an unverified harness identity, a dirty launcher, post-run workspace
  contamination, non-empty account remote settings, a residual skill invoked, credential residue,
  a trial process that survives the post-run sweep.
- Confinement is reported separately: `isolation.confinement` `{verdict, selftest[]}`.
- Check status `asserted` exists; `no-host-mutation` and `cross-arm-isolation` can never say `met`.
- Every receipt has `b5: {status: "not-established", reason: [...]}` and a `seal`.
- New fields: `harness.identity`, `harness.accountDelivered`, `auth.operatorConfigDir(Source)`,
  `composition.specEnvValueSha256`, `isolation.postRunScan`, `isolation.processSweep` (2026-12-04,
  optional: older v2 receipts lack it). The contrast key gains
  `specEnvValueSha256` and `accountDeliveredSha256`.

v1 receipts (for example `qualification/minimum-2026-12-03/`) still verify, on a legacy path
that warns they are unsealed; `contrast` accepts only v2.

## Receipt sealing

When a launch writes its receipt it appends one line to
`~/.local/share/claude-zero-bench/ledger/receipts.jsonl` (override: `$CLAUDE_ZERO_BENCH_LEDGER`):
the receipt's `sealSha256` (sha256 of its canonical JSON, keys sorted, without the `seal`
block), every artifact's sha256, and the sha256 of the previous ledger line (a hash chain).
`verify-receipt`:

- re-derives the seal from the receipt it is given and checks it against the **verifier's**
  ledger (`--ledger`, else the default), never a path the receipt names;
- checks the chain, and that the receipt id appears exactly once;
- re-hashes every artifact; a missing artifact is an error unless `--allow-missing-artifacts`.

So an after-the-fact edit (a field, a recomputed contrast key, an artifact plus its recorded
hash) no longer verifies, and the confined agent cannot reach the ledger at all.

**Honest limit.** The ledger is a file of the operator's account. The launcher sets the BSD
user append-only flag (`chflags uappnd`) on the default path, which stops tools and accidents
from truncating or rewriting it, but the same account can clear the flag and rewrite the whole
chain consistently. The seal is tamper-evident against edits that do not also rewrite the
ledger, and against the agent; it is not proof against the operator. Anchoring the chain head
where the operator cannot rewrite it (a signed commit, a remote append-only log) is a founder
decision.

## B5: what this backend cannot establish

Every receipt says `b5.status: not-established`. The reasons are structural, not bugs:

- it runs on the operator's workstation and login session (shared kernel, user account,
  WindowServer and per-user services); Seatbelt narrows what the tree can reach but is not an
  independent boundary;
- the harness is the operator's auto-updating Claude Code install, not a launcher-owned one;
- the [open channels](#open-channels-this-launcher-does-not-close) above stay open;
- the subscription account delivers remote settings and policy limits into every session
  (hashed and gated, not controlled);
- file metadata stays visible and system trees readable.

**Founder decision.** A backend that could establish B5 needs, at minimum, a harness that is
a launcher-owned install, separate from the operator's, that updates as Claude Code does and is
hash-recorded on every trial (pinning there is a founder question, not assumed), **and** a principal that is not the operator: a dedicated non-login macOS
user per trial (or per arm), or a per-trial VM. Which of these, where it runs, and how the
subscription login reaches it without exposing the operator's credential are founder choices;
this launcher does not assume Docker, a cloud runner or a remote host.

**Founder question: the floor's `--setting-sources project`.** The doorless floor (core T9b,
placebo-of-record, not changed here) loads project settings from the cwd. The 948a54d
qualification showed a case-variant `ws/.Claude/settings.json` loading its `env` into the floor
with nothing in `system:init` revealing it (`system:init` does not report settings sources or
applied env). It is now closed by three launcher layers: case-folded static refusal, Seatbelt
denying read and write of those names under `ws/`, and the post-run rescan; the battery's
`contam2` run with static checks disabled shows the canary no longer loads. It is still a
channel the launcher closes rather than one the route does not open: the curated route runs
with `--setting-sources ''`. Should T9b need `project` at all?

## Fail-closed list

Every item below ends in a refusal code and a receipt. Each has a test in `test/`, except `PROXY_FAILED`, which has no seam that makes the loopback listener fail.

- **Paths**: a name that becomes a path component (a skill's `name:` frontmatter or directory name, `suite.id`) outside the grammar `^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$`, or any write target of the compiled fs plan that does not resolve inside the trial's session dir, lexically and through the real path of its deepest existing ancestor (`PATH_UNSAFE`). Checked before anything is written, by `plan` too.
- **Spec**: invalid or unknown field (`SPEC_INVALID`); unknown kind (`UNKNOWN_ARM_KIND`); product floor as placebo (`PRODUCT_FLOOR_AS_PLACEBO`); placebo role mismatch (`PLACEBO_ROLE_MISMATCH`); route assertion mismatch (`ROUTE_MISMATCH`).
- **Skills**: wrong skill count (`SKILL_COUNT`); missing `SKILL.md` (`SKILL_NOT_FOUND`); hash mismatch, before or after the copy (`SKILL_HASH_MISMATCH`); Skill tool missing (`SKILL_TOOL_MISSING`).
- **Prompt and seed**: prompt, template or trigger hash (`PROMPT_HASH_MISMATCH`); prompt not equal to template plus trigger (`PROMPT_COMPOSITION_MISMATCH`); seed layout, hash or contamination (`SEED_LAYOUT`, `SEED_HASH_MISMATCH`, `SEED_CONTAMINATED`). Contamination names are matched case-folded and Unicode-normalised (`.Claude/`, `claude.md`, `.MCP.json`, `Agents.md` all count); git hooks, a `.git` gitdir pointer, and repo-local `core.hooksPath`/`fsmonitor`/`filter`/`sshCommand`/`pager`/`editor` config count too.
- **Trial directory**: unusable trial root (`TRIAL_ROOT_UNUSABLE`); trial dir reuse (`TRIAL_DIR_EXISTS`); unmasked ancestor contamination (`ANCESTOR_CONTAMINATED`).
- **Environment**: forbidden spec env (`ENV_FORBIDDEN`); unreviewed env name in the child (`ENV_ENVELOPE_VIOLATION`).
- **Harness**: harness missing or version unreadable (`HARNESS_MISSING`, `HARNESS_VERSION_UNREADABLE`); no valid Anthropic (`Q6L2SF6YDW`) signature, checked before the binary runs and before auth (`HARNESS_UNVERIFIED`).
- **Auth**: no login, or a token expiring before the trial ends (`AUTH_UNAVAILABLE`); auth failure reported by the harness (`AUTH_FAILED`).
- **Confinement**: confinement unavailable (`CONFINEMENT_UNAVAILABLE`); the per-launch self-test of the profile finds an open channel (`CONFINEMENT_SELFTEST_FAILED`); bypass without confinement (`BYPASS_REQUIRES_CONFINEMENT`); proxy start failure (`PROXY_FAILED`).
- **Live session**: inventory mismatch, which kills the process group at init (`INVENTORY_MISMATCH`); no `system:init` (`INIT_NOT_OBSERVED`); any hook event (`HOOK_OBSERVED`); the brokered credential found on disk after the run (`CREDENTIAL_RESIDUE`).

## Auth

The default is the operator's existing subscription login:

- The launcher reads it once from the macOS login keychain item of one config dir: `--operator-config-dir`,
  else `$CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR`, else `$CLAUDE_CONFIG_DIR`, else `~/.claude`.
- **Before** auth, the harness binary must carry a valid code signature from Anthropic's team
  `Q6L2SF6YDW` (`codesign --verify --strict` plus the designated requirement
  `anchor apple generic and certificate leaf[subject.OU] = "Q6L2SF6YDW"`). Otherwise the launch is
  refused `HARNESS_UNVERIFIED` and the binary is never even run: the operator's token is never
  brokered to an unverified binary. (Tests replace this gate with a seam; such a launch is always
  `invalid`.)
- It never refreshes the login.
- It refuses when the token would expire within the trial timeout plus 5 minutes.
- It passes the access token on a pipe (`CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR=3`), never through env, argv or disk.
- Under confinement the session cannot reach the keychain: the `SecurityServer` mach lookup and `/usr/bin/security` exec are denied.

**Herdr panes and other shells without `CLAUDE_CONFIG_DIR`.** A Herdr pane's shell does not
inherit the variable, so the launcher would look at `~/.claude` and refuse `AUTH_UNAVAILABLE`.
The refusal names the dir it looked for (and how it chose it) and the supported fixes; it never
suggests starting `claude` yourself, which would be a launch outside the launcher. In a pane,
pass the dir explicitly, resolved in the orchestrator's shell:

```bash
OPCFG="$CLAUDE_CONFIG_DIR"
herdr pane run "$ARM" claude-zero-bench run --operator-config-dir "$OPCFG" --spec /abs/arm.json
# or, in the pane's shell: export CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR=<dir>
```

No interactive step is needed. The optional alternative is `claude setup-token`, which the
operator runs once, interactively. Store its token in a 0600 file and pass it with
`--auth-token-file`. The launcher never runs `setup-token` itself.

## Install and uninstall

```bash
node packages/claude-zero-bench/scripts/install.mjs              # installs HEAD; refuses a dirty tree
claude-zero-bench --version                                      # "claude-zero-bench 0.1.0 (<commit12>)"
~/.local/share/claude-zero-bench/uninstall.sh                    # or: node .../install.mjs --uninstall
```

Host changes, all reversible:

- `~/.local/share/claude-zero-bench/` holds `releases/<commit>/`, the `current` and `previous`
  symlinks, `uninstall.sh` and `INSTALL-LOG`. Each install switches `current` atomically, points
  `previous` at the release `current` named before, and prunes every other release.
- `~/.local/share/claude-zero-bench/ledger/receipts.jsonl` is the append-only receipt ledger
  (written by launches; see [Receipt sealing](#receipt-sealing)). Neither install nor uninstall
  removes it.
- `~/.local/bin/claude-zero-bench` is a symlink into `current`.

Nothing else is touched. In particular the install leaves alone:

- the customer `claude-zero` install (`~/.local/share/gaia-skill-heaven`);
- Claude Code's settings;
- `~/.cswap`.

## Re-probing a new Claude Code version

The version is recorded, not pinned. A new version that changes the inventory fails closed with
`INVENTORY_MISMATCH`. To re-probe:

1. Run `probe` for each kind (`placebo`, `route-matched-placebo`, `single-skill`, `product-floor`).
2. Compare `inventory.observed` with `src/inventory.ts` `RESIDUALS`.
3. Re-check the `--settings` knob and the `design`/`doctor` gating.
4. Update `RESIDUALS` from evidence, never by guess, and record the result in `qualification/PROBES.md`.

## Tests

```bash
npx vitest run packages/claude-zero-bench    # a fake /bin/sh harness; the live minimum is qualification/run-minimum.mjs
```
