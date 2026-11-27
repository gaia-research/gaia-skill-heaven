# #40 — MCP configuration validation handoff

**Status:** READY FOR REVIEW (draft PR #294). Not merged and not released. #40 stays open.

## What was missing

The reconciliation of #40 on 2026-10-07 found one criterion with no evidence: *"MCP
configuration validation rejects secrets and unsafe/unsupported declarations."* #183
added only the `SECURITY.md` contract. No validator or test enforced it.

## What landed

- `scripts/check-mcp-config.mjs`, run as `npm run check:mcp` and in CI as *Validate the
  plugin's MCP declarations*.
  - **Root `mcp.json`:** checked against the Agent Plugins 1.0.0 MCP schema and the
    spec's §7.2/§9 rules.
  - **Client shims** (`.mcp.json`, `.codex.mcp.json`, `mcp_config.json`): each is held
    to the stdio subset that client was probed with.
  - **Manifest-declared servers:** inline servers and paths in
    `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` are checked.
  - **Embedded credentials:** rejected. Findings never print the matched value.
  - **Host-managed references in the Claude shim** (`${VAR}`, and `${user_config.*}`
    declared in the manifest) are accepted.
- `test/mcp-config-validation.test.ts`: positive and negative tests that use synthetic
  fixtures only.
- `SECURITY.md`: one paragraph on what the gate enforces.

## Validation

- `npm run check:mcp`: passes on the shipped plugin (all 4 MCP files).
- Focused tests: `mcp-config-validation` and `agent-plugin`, all passing.
- `npm run typecheck`: clean.
- Full `npm test`: 9 failures. The same 9 tests also fail on unmodified `main`
  (8446803) in the cloud container. They are in `campaign-u1`, `hermetic-session-env`,
  `installer-epilogue` and `installer-onboarding`, and this change does not introduce
  them.
- Not run here: the `claude plugin validate` CI steps, and the Windows job. CI covers
  both.

## Review

Native `/code-review` at medium effort, run 4 rounds. Each round's actionable findings
were fixed in their own commit. Two nits were left as they are, to stay conservative:

- A credential-named key whose value is only a plugin-data path is still flagged. Use
  `*_FILE`/`*_PATH` naming for such keys.
- The scan for stray MCP files only looks at the plugin root.

## Blocker for the owner (governance, not decided)

The spec allows `streamable-http`/`sse` servers in a portable `mcp.json`. Whether Skill
Heaven may **ship** a remote server has not been ratified. The gate checks such a
declaration against the spec and the secret rules, and does not rule on whether it is
allowed. The shims reject remote transports because those were never probed (M0), not
on policy grounds.

`docs/AGENT-PLUGIN.md` is unchanged: it sits under the U9 whole-file snapshot gate
(`test/ultra-proof-gate.test.ts`).
