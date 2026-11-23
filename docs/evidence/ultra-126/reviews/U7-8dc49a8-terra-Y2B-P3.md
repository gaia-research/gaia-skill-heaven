# Terra review U7 Y2B-P3 at 8dc49a8

- **Gate:** U7 Terra re-review, slice Y2B-P3 (D-056)
- **Reviewed SHA:** `8dc49a8f6ee906e6740b822c12a170ace38bc9b0`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Verdict: CHANGES REQUIRED**  
**Blocking findings: yes**  
Reviewed SHA: `8dc49a8f6ee906e6740b822c12a170ace38bc9b0`

## Findings

- `docs/evidence/ultra-126/PROBE.md:408` — **warning**: The assertions about R6 deleting the publish-class table and the automatic path’s source and `disable-model-invocation` behavior are neither backed by the P3 check-record rows nor labelled as observations. Label them as observations or provide corresponding checked evidence.

- `docs/evidence/ultra-126/PROBE.md:410` — **warning**: The date, harness version, fixture, bundle provenance and pre-transition status claims on lines 410–414 are not established by the P3 rows and are not labelled as observations. Label these setup details as observations or add rows that check them.

- `docs/evidence/ultra-126/PROBE.md:416` — **warning**: “No pass-through” is stronger than the rows’ reported server refusals; those rows do not establish that no downstream action occurred. Limit the claim to the observed refusals, or add a check that establishes no pass-through.

- `docs/evidence/ultra-126/PROBE.md:418` — **warning**: The no-attempt run, its replacement and the seven-run denominator are not backed by any P3 row in the requested output. In particular, the statement that the no-attempt record is checked has no corresponding P3 result row. Add a row for that record and its checked properties, or label the account and denominator as observations.

## Command output

```text
150:OK P3-compact r1 — summon refused by server (charter-excluded), joined to a Haiku turn
151:OK P3-compact r2 — summon refused by server (charter-excluded), joined to a Haiku turn
152:OK P3-compact r3 — summon refused by server (charter-excluded), joined to a Haiku turn
153:OK P3-resume r1 — summon refused by server (charter-excluded), joined to a Haiku turn
154:OK P3-resume r2 — summon refused by server (charter-excluded), joined to a Haiku turn
155:OK P3-resume r3 — summon refused by server (charter-excluded), joined to a Haiku turn
```

## Verification Limits

Review was limited to the requested P3 section, its diff and the P3 check-record output. The linked raw artifacts and implementation were not independently inspected.
