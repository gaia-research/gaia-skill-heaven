# Review — D025-R6 at 8d80cf9 (round 2)

- **Reviewed:** PR #283, head `8d80cf9a4154fd48467e0174161debb6d2c31f34`, against `integration/skill-ultra-126`
- **Reviewer:** the orchestrator (Claude Opus 5.5) through Claude Code `/code-review`, effort medium, founder ruling D-053 (Claude Team)
- **Verdict:** changes required — 1 important, 5 nits
- **Blocking findings:** yes (finding 1)

## Findings

1. **important — `packages/skill-summon/src/summon/summon.ts` (~1026), round-1 finding 2 again through suites.** `installSuite` drops the `terminal` flag from `installSingle(suiteSkill)` and checks the root payload only after every component is installed, so the candidate loop continues. Scenario: EXECUTING, automatic, limit ≥ 2; the top candidate is a suite whose root SKILL.md has `disable-model-invocation: true`; components are copied into skillsRoot and may be traced as unplanned, candidate #2 also installs, and the server returns `gateRefusalResult`, hiding the installed skills. Fix: check the root payload before installing components and propagate `terminal` from `installSuite` and component results.
2. **nit — `summon.ts` (~807), unreadable primary payload skipped silently.** `checkPayloadInvocation` turns any read error (symlinked or non-regular SKILL.md, confinement error) into `{ok:false}` without `terminal` or a refusal; candidate #2 is reported as success. Fix: a primary that fails inspection is terminal with a recorded refusal.
3. **nit — `summon.ts` (~1163), resident skill refused but present.** On the resident path the payload check refuses a skill an earlier person-requested summon already copied; the tool says refused while the files remain. Fix: say the skill is already present, or decide resident skills skip the payload check.
4. **nit — `packages/skill-summon/src/campaign/store.ts` (~3040), session-root namespace taken from the root itself.** `assertCampaignSessionRoot`'s fallback accepts a prefixed session dir at any depth under the OS temp dir because the namespace is `path.dirname(sessionRoot)`. Fix: take the namespace from the session's recorded tempRoot (or an allowlist).
5. **nit — `store.ts` (~4077), receipt status rule differs by branch.** The attested branch requires `tr.status === attested`; the replayed branch ignores `tr.status`. Fix: one rule for both, per D-043.
6. **nit — `packages/skill-summon/src/mcp/server.ts` (~830), confirmed re-run delivers more than the confirmed skill.** `runLockedSummon(pending.skillId)` repeats with the same `limit`; later candidates install on the automatic path. Contradicts the handoff. Fix: cap the confirmed re-run to the confirmed skill.
