# Review U9 at aa47673 (/code-review, round 13)

- **Gate:** U9 Phase 1 review (D-073: `/code-review` at effort medium)
- **Reviewed:** PR #290, head `aa47673e1aac372dbe58bf7ce53f1409398e63c2`, against `integration/skill-ultra-126`
- **Reviewer:** Claude Code `/code-review medium 290`, run by the orchestrator
- **Verdict:** 7 nits, no important finding: no false pass and no false fail on a legitimate path
- **Blocking findings:** all seven before the merge (four made the checker fail open against its own threat model: 1, 3, 4, 5)
- **Round-12 findings:** not re-raised (closed)
- **Direction:** the narrowest change per finding; no new architecture, no refactors.
- **Disposition:** all seven fixed in round 14 (lane U9). Each has a test that fails without it (mutation check in the handoff).

## Findings

1. **nit: `scripts/proof-check.mjs:310`, an unreadable `hooks.json` silently skipped source 3.** `ourHookCommandSet` walked `null` on a read error, giving an empty set, so no hook output was recognised or scanned.
   **Disposition: fixed, as a checker error (exit 2 with the reason),** the way the checker already treats its own unreadable inputs (the campaign vocabulary: exit 2 and a message on stderr). An unreadable `hooks.json`, or one that declares no hook command, throws; `check()` loads the set before it reads any session log, so the run stops with `proof-check: cannot read the Console's hooks.json…` and no verdict. Without a session log there is no hook output to recognise and the check runs. The file is the checker's own, so it is read within the default bound, not a test-lowered one. Test: a copy of the checker beside a malformed, empty (`{}`) or missing `hooks.json` exits 2 with the reason and prints no verdict; with the real file it exits 0.
2. **nit: `:1504`, an `incidents.json` that exists but cannot be read passed as "no incidents".**
   **Disposition: fixed.** Only a file that is not there is "no incident records"; a malformed, oversized or symlinked one is `ok: false`. The answer step then says the answer digests are bound by seq only, and why. Test: a malformed `incidents.json` with no incident sha in the trace is reported in the answer step; a missing one is not.
3. **nit: `:944`, the free-text exemption was inherited by everything below a free field.**
   **Disposition: fixed.** Only a free field's own strings (directly, or in arrays under it) are exempt; an object below a free field is walked with every check, its own keys deciding again. A free string that parses whole as JSON is a structure, not a mention, and is walked with every check. Tests: `evidence: [{digest: {text: "…multiplexed=true"}}]` is flagged; a JSON-encoded operator record with `multiplexed: true` inside `options` is flagged (`multiplexed: true`, not a proof-grade entry); a mere mention of `"op": "decide"` and `optIn: true` in an option still passes with exit 0 (round 12).
4. **nit: `:919`, a non-boolean `multiplexed` or `optIn` was not flagged on ordinary objects.**
   **Disposition: fixed.** Any object (none is free text now) where `multiplexed` or `optIn` is present with a value other than exactly `false` is flagged, the reason naming the value. Tests: `"true"`, `null` and `1` are flagged; `false` is clean.
5. **nit: `:1325`, a `next` that returned no unit could take an entry the product did not write for it.**
   **Disposition: fixed.** A deferred `next` takes only an accepted entry: `ops/next.ts` writes an accepted entry for a successful call, and its refused person-required entry belongs to a refusal result, which the join never defers. Calls that must join are assigned first, in log order, and only then the optional ones, so an optional call never takes an entry a later call needs. Tests (product-driven, round 13 harness): a captured "no unit" `next` result logged before two pre-approval regroups (each writes an accepted null-unit entry) no longer takes one of theirs; a refused null-unit entry appended through the store as `next.ts` writes it (person-required path) is not joined to a "no unit" result logged right after it, before the product's own `next` hands out the independent unit.
6. **nit: `:687`, the explanation indices were counted, not checked.**
   **Disposition: fixed.** The indices must be exactly `0..n-1`. Test: an explain output shifted by one is invalid; the real one is valid.
7. **nit: `test/ultra-proof-gate.test.ts:228`, the allowlist parser kept `\r`.**
   **Disposition: fixed.** The allowlist is split on `/\r?\n/`. Test: the allowlist rewritten with CRLF parses the same, tags included.
