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
- Receipt: [`schema/launch-receipt.v1.schema.json`](schema/launch-receipt.v1.schema.json) (`gaia.claude-zero-bench.launch-receipt/v1`)
- Why a new package: [`REUSE-AUDIT.md`](REUSE-AUDIT.md). Probe findings: [`qualification/PROBES.md`](qualification/PROBES.md)

## Commands

```
claude-zero-bench plan        --spec arm.json   compile only: nothing created, spawned or authenticated
claude-zero-bench probe       --spec arm.json   full envelope, killed at system:init (inventory check, ~0 tokens)
claude-zero-bench run         --spec arm.json   one headless trial (stream-json)
claude-zero-bench interactive --spec arm.json   a live session (Herdr pane); a headless preflight verifies the inventory first
claude-zero-bench verify-receipt <receipt.json>
claude-zero-bench contrast <receipt.json>... [--allow-mixed-route]
claude-zero-bench hash <dir>                    tree-v1 hash for skills[].sha256 / workspace.sha256 / door.sha256
claude-zero-bench --version                     version + the commit it was built from ("dirty" if not clean)
```

Launch options:

- `--claude-bin <path>`
- `--auth-token-file <0600 file>`
- `--operator-config-dir <dir>`
- `--receipt-out <path>`
- `--qualification-disable-static-checks`: qualification only. A launch made with it is always `invalid`.

Output and exit codes:

- stdout is one JSON line: `{status, exitCode, evidenceClass, receiptPath, streamPath, trialDir, cwd, refusal}`.
- Exit codes: `0` completed, `2` usage, `3` refused (also for a failed `verify-receipt` or `contrast`), `4` failed, `5` timeout.

## Interface for integrators (stable in v1)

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

**Names arbor-lab depends on.** These are never renamed in v1:

| Name | Where | Meaning |
|---|---|---|
| `private-tmp` | `isolation.checks[].id` | TMPDIR / CLAUDE_CODE_TMPDIR inside the trial (`met` when confined) |
| `stream`, `stderr` | `artifacts.<name>` `{path, sha256, bytes}` | the harness's stream-json stdout and its stderr |
| `heaven-set:<id>` | `inventory.observed.skills`, `inputs.skills[].listingName`, Skill tool `input.skill` | the listing name of every admitted skill (plugin `heaven-set`) |
| `maskedByConfinement` | `isolation.contamination[]` (ancestor items) | true = the path is unreadable under the active confinement, so it cannot load |
| `arm.route` | receipt | `floor` \| `curated` \| `product-floor` |
| `arm.placeboVariant` | receipt | `doorless-floor-of-record` \| `route-matched` \| null |
| `contrast.keySha256` | receipt | equal keys = comparable arms |
| `inputs.prompt.templateSha256` / `triggerSha256` | receipt, when the spec declares `prompt.template` | template (keyed) and the arm's trigger (reported, not keyed); `contrast.key.promptTemplateSha256` replaces `promptSha256` (null) |
| `promptVariesByArm` | `contrast` output | true = the prompts differ only in the declared, verified triggers |

The other check IDs are listed in the receipt schema's `isolation.checks` description.

**Compatibility.** v1 only gains optional fields. A required field or a changed meaning bumps
the schema version.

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
| skill `design` | — | yes | yes | Artifact-type command. Survives `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`, `CLAUDE_CODE_DISABLE_ARTIFACT=1` and `enableArtifact:false` |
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
- **OS confinement**: what the whole process tree can actually do. It uses a macOS Seatbelt
  profile via `/usr/bin/sandbox-exec`, plus a loopback CONNECT proxy with a host allowlist.

Claude Code's own Bash sandbox cannot nest inside a Seatbelt profile (`sandbox_apply` EPERM),
so the outer profile covers the whole tree instead.

The status column assumes `confinement: required`, the default. With `disclosed-none`, every
os-confinement row is not met and the class is at most `smoke`.

| Requirement (brief §4; version pin replaced by the "dont pin" ruling) | Check id | Status |
|---|---|---|
| Disposable trial directory, opaque name | `disposable-trial-dir` | met |
| Fresh harness config, no operator config | `fresh-harness-config` | met |
| Harness version recorded and verified every launch (not pinned) | `harness-version-recorded` | met (version, binary sha256 and codesign recorded; init version must equal `--version`) |
| Explicit model, effort, permission, tools | `explicit-model-effort-permission` | met |
| No unintended skills, hooks, plugins, MCP servers or instructions | `no-unintended-skills-hooks-plugins-mcp-instructions` | met with residual (named residuals above) |
| Residual skills never used | `residual-skill-not-invoked` | checked per run |
| No inherited history or memory | `no-inherited-history` | met |
| Admitted dependencies explicit and hashed | `admitted-dependencies-explicit` | met |
| Private TMPDIR | `private-tmp` | met |
| Controlled environment | `controlled-env` | met with residual (the harness injects its own `CLAUDE_CODE_MESSAGING_TOKEN` into Bash children) |
| Subscription auth without credential exposure | `subscription-auth-without-exposure` | met with residual (the token transits launcher memory; the agent uses the session's own API by design). **Not met unconfined**: any Bash can read the operator's full OAuth credential from the keychain |
| No host mutation | `no-host-mutation` | met |
| Filesystem restriction | `filesystem-restriction` | met with residual (metadata and system dirs readable) |
| Network restriction | `network-restriction` | met with residual (allowlisted hosts reachable by any process in the tree) |
| Execution restriction | `execution-restriction` | met with residual (a denylist of 10 binaries, not an allowlist) |
| Cross-arm isolation (concurrent arms) | `cross-arm-isolation` | met (the trial root is unreadable; each trial sees only itself) |
| Launcher provenance | `launcher-commit-clean` | met for installed releases; a dirty or unknown launcher caps the class at `smoke` |
| **B5: clean sandboxed installs** | — | **not met.** This is a workstation launcher. `evidenceClass` is `invalid`, `smoke` or `sandboxed-candidate`, never B5 |

## Fail-closed list

Every item below ends in a refusal code and a receipt. Each has a test in `test/`, except `PROXY_FAILED`, which has no seam that makes the loopback listener fail.

- **Spec**: invalid or unknown field (`SPEC_INVALID`); unknown kind (`UNKNOWN_ARM_KIND`); product floor as placebo (`PRODUCT_FLOOR_AS_PLACEBO`); placebo role mismatch (`PLACEBO_ROLE_MISMATCH`); route assertion mismatch (`ROUTE_MISMATCH`).
- **Skills**: wrong skill count (`SKILL_COUNT`); missing `SKILL.md` (`SKILL_NOT_FOUND`); hash mismatch, before or after the copy (`SKILL_HASH_MISMATCH`); Skill tool missing (`SKILL_TOOL_MISSING`).
- **Prompt and seed**: prompt, template or trigger hash (`PROMPT_HASH_MISMATCH`); prompt not equal to template plus trigger (`PROMPT_COMPOSITION_MISMATCH`); seed layout, hash or contamination (`SEED_LAYOUT`, `SEED_HASH_MISMATCH`, `SEED_CONTAMINATED`).
- **Trial directory**: unusable trial root (`TRIAL_ROOT_UNUSABLE`); trial dir reuse (`TRIAL_DIR_EXISTS`); unmasked ancestor contamination (`ANCESTOR_CONTAMINATED`).
- **Environment**: forbidden spec env (`ENV_FORBIDDEN`); unreviewed env name in the child (`ENV_ENVELOPE_VIOLATION`).
- **Harness**: harness missing or version unreadable (`HARNESS_MISSING`, `HARNESS_VERSION_UNREADABLE`).
- **Auth**: no login, or a token expiring before the trial ends (`AUTH_UNAVAILABLE`); auth failure reported by the harness (`AUTH_FAILED`).
- **Confinement**: confinement unavailable (`CONFINEMENT_UNAVAILABLE`); bypass without confinement (`BYPASS_REQUIRES_CONFINEMENT`); proxy start failure (`PROXY_FAILED`).
- **Live session**: inventory mismatch, which kills the process group at init (`INVENTORY_MISMATCH`); no `system:init` (`INIT_NOT_OBSERVED`); any hook event (`HOOK_OBSERVED`); the brokered credential found on disk after the run (`CREDENTIAL_RESIDUE`).

## Auth

The default is the operator's existing subscription login:

- The launcher reads it once from the macOS login keychain item for `$CLAUDE_CONFIG_DIR`, or for `--operator-config-dir`.
- It never refreshes the login.
- It refuses when the token would expire within the trial timeout plus 5 minutes.
- It passes the access token on a pipe (`CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR=3`), never through env, argv or disk.
- Under confinement the session cannot reach the keychain: the `SecurityServer` mach lookup and `/usr/bin/security` exec are denied.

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

- `~/.local/share/claude-zero-bench/` holds `releases/<commit>/`, the `current` symlink, `RELEASE.json`, `uninstall.sh` and `INSTALL-LOG`.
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
