# D-025: full-scope Terra gate over the integration branch

Every unit cleared its own Terra review, but several of those passes were bounded (U0b's
PASS came from a narrowed scope). Before PR #256 is marked ready, Terra reads the whole
PR diff (`origin/main...integration/skill-ultra-126`) in slices. Each file is reviewed in
full exactly once at a recorded SHA; a file that changes after its slice was reviewed is
reviewed again.

The orchestrator launches each slice with
`~/.pi/agent/bin/pi-reviewer --agent reviewer-shared --cwd <review worktree> --timeout 10800 --json --prompt-file <slice prompt>`
in a visible herdr tab and saves Terra's text verbatim to
`reviews/D025-<slice>-<shortsha>.md` with the runner receipt. The orchestrator does not
review. Blocking findings go to a repair lane (COMMON.md, "Lane roster and escalation");
Terra then reviews the repaired HEAD.

## Slices

| Slice | Paths | When |
|---|---|---|
| S1a `core-engine` | `packages/core/src/campaign/{engine,schema,trace-format,types,vocabulary,status,explain,index}.ts`; tests `campaign-engine`, `campaign-terminals`, `campaign-charter-validation` | Phase 1: now. U5, U6 and U7 do not own these files. |
| S1b `core-manifest` | `packages/core/src/campaign/manifest.ts`; test `campaign-manifest` | Phase 1 |
| S1c `core-queue` | `packages/core/src/campaign/{queue,receipts,units}.ts`; test `campaign-u4` | Phase 1 |
| S1d `core-cli-arbor` | `packages/core/src/cli.ts`, `src/index.ts`, `src/arbor/**`; tests `campaign-cli`, `arbor-*`; `test/fixtures/arbor/**` | Phase 1 |
| S2a `root-tests` | root `test/**`, `vitest.config.ts`, `scripts/**`, `package-lock.json` | Phase 1 |
| S2b `surfaces` | `packages/console/**`, `packages/status/**`, `plugins/skill-heaven-console*/**`, `plugins/skill-heaven/{commands,scripts,data}/**`, `docs/PLAN.md`, `docs/SPEC.md` | Phase 1 |
| S3 `summon-runtime` | `packages/skill-summon/**`, cut into sub-slices of about 2,500 lines when phase 2 starts, and that the bundled `plugins/skill-heaven/mcp/skill-summon.mjs` equals the build output | Phase 2: after U5, U6 and U7 are integrated. |
| S4 `evidence-and-whole-tree` | `docs/evidence/ultra-126/**` (privacy, no images, claims match the committed logs), the one full `npm test` at the final HEAD in the three session modes, typecheck, the three builds with no drift, `tools/list` | Phase 2 |
| S5 `delta` | Any phase-1 file changed since its phase-1 SHA | Phase 2 |

What the first runs taught (records in `reviews/D025-*-2dfa8ed.md` and `D025-S1-3754ad2.md`):

- One run over all of `packages/core` read five files and stopped. Slices are now about
  2,500 lines or less.
- The reviewer's tool output is capped at about 50 KB per call and its context is finite.
  Prompts tell it to read one file per call, and carry the invariants inline so it does
  not spend context on the plan.
- **How each kind of file is reviewed.** A new file is read in full. An existing file with
  a small change is reviewed from its per-file diff plus every function the diff touches
  and their callers. A **generated** file (the `plugins/**` bundles built by
  `build:mcp`, `build:status` and `build:console`) is not read: the reviewer rebuilds it
  and reports any drift, and reads its diff. Generated data records are checked by
  command (parse, hash, index agreement, privacy grep) and read individually where the
  slice says so.
- S2a, S2b, S2b2 and S2b3 came back incomplete and were re-run as S2a2, S2b1, S2b2a,
  S2b2b and S2b3b. An incomplete record is kept, never counted as a pass.

## What every slice asks Terra

1. Correctness and regressions in the slice's files, read in full with their callers.
2. The plan's security invariants (`docs/plans/2026-11-15-skill-ultra-campaign-126.md`
   section 6; section 5.3 on operator channels): agent text can never manufacture operator
   authority; the trace is append-only and the engine fold is pure; fail closed on a
   multiplexer without the exact opt-in.
3. Repository rules: P3 (never write outside a disposable session dir), D6 (no
   `gaia-research` import; vendored helpers keep parity), no runtime dependencies,
   nothing on the ladder refuses or gates by rung.
4. Test quality: each test asserts what its name claims; flag vacuous or self-fulfilling
   tests and any weakened assertion in `test/authority-regression.test.ts`.
5. Privacy: no credentials, private absolute paths or personal data.
6. **Coverage report:** list every file in the slice as `read in full` or `not read`.
   The slice is sized to be read completely in one run, with a three-hour limit and no
   turn limit, so keep going until every file is read. A file may be `not read` only when
   a tool error stopped you; then the verdict is `blocked: incomplete`, never PASS.

Output: reviewed SHA, verdict, `Blocking findings: yes|no`, each finding with file:line,
severity and a fix, then the coverage report and the commands run.
