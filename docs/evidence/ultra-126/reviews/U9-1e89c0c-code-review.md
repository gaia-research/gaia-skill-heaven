# Review U9 at 1e89c0c (/code-review, round 9)

- **Gate:** U9 Phase 1 review (D-073: `/code-review` at effort medium)
- **Reviewed:** PR #290, head `1e89c0c61b7c93150a365136793bb278db592c7a`, against `integration/skill-ultra-126`
- **Reviewer:** Claude Code `/code-review medium 290`, run by the orchestrator; product claims checked against `engine.ts`, `report.ts`, `next.ts`, `checkpoint.ts`, `hooks.json` on the integration branch
- **Verdict:** changes required: 3 important, 3 nits
- **Blocking findings:** yes (1 to 3)
- **Round-8 findings:** not re-raised (closed)

## Findings

1. **important: `scripts/proof-check.mjs:1482`, an incident from exhausted bounds is not recognised.** When a unit exhausts recoverLimit and reopenLimit, `report` appends an engine `verify` entry with a convergence incident (EXECUTING -> CONVERGENCE, requiresPerson; `engine.ts:238-255`). The `incident` step only accepts an agent `incident` entry, so incident, answer and resume-queue all come back MISSING (INCOMPLETE, 3 of 13) though every §8 behaviour happened. Fix: also accept an accepted engine verify entry to CONVERGENCE with personRequired true.
2. **important: `scripts/proof-check.mjs:501`, the checked entries and the change-detection copy come from different reads.** Entries come from the streamed read; `before` is read afterwards; a write in between goes unnoticed, so steps can be judged on entries skill-zero never verified. Fix: read once into a buffer and parse the entries from it (or take the reference copy before streaming).
3. **important: `scripts/proof-check.mjs:1431`, `charter.json` and `recon.json` are not checked against the verified trace.** Limits, acceptance commands and the manifest are read as they are now; after an amendment the latest revision's values are used, not those in force at the failure or summon, and an edited file changes the verdict. Fix: verify content and sha against the trace's propose/amend event for the revision each entry ran under, or read those fields from the trace events.
4. **nit: `:1489`, only the first incident and first approval are considered.** Fix: walk incidents in order and take the first with a complete answer and resume chain; report non-proof-grade ones on their own.
5. **nit: `:222`, Skill Heaven hooks recognised by filename suffix.** Fix: match the full logged command from `plugins/skill-heaven-console/hooks/hooks.json`, plus plugin identity where the log carries it.
6. **nit: `test/ultra-proof-gate.test.ts:62`, a stale JSDoc block above `proofCompleteText`.** Fix: delete it.
