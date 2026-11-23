# Review U9 at 112093e (/code-review, round 14)

- **Gate:** U9 Phase 1 review, last round
- **Reviewed:** PR #290, head `112093eb229ff6bdc60f34c06cbaba3c5cc64333`, against `integration/skill-ultra-126`
- **Reviewer:** /code-review medium on Claude Sonnet (D-076)
- **Verdict:** 1 important, 4 nits
- **Stopping rule (D-076):** only the privacy finding gets a code or doc change this round; the other four are dispositioned by the orchestrator below and not reopened.
- **Disposition:** 1 fixed in round 15 (lane U9); 2 no change, with evidence; 3, 4 and 5 follow-ups for Phase 2.

## Findings

1. **important: `docs/evidence/ultra-126/PROOF-RUNBOOK.md:253`, the privacy promise.** The runbook said `proof-check.txt` holds structural values only, but the output printed the gap query text, the acceptance `receipt.command`, the `--campaign-explain` text and skill ids. A person sharing the file under that promise could leak repo text or private paths into `PROOF.md`.
   **Disposition: FIX (done).** The output now matches a promise the runbook can keep. Text from the run is shown as a sha256 prefix and a length (`sha256:<12 hex> (<n> chars)`), never as text: the gap query and the agent's summon query (equal digests still show the match), the acceptance command, every `--campaign-explain` line (text and JSON output), `skill-zero`'s error text when the trace does not verify, any op name outside the vocabulary in a rejection message, an operator-record field name outside the mapping, and a lens status outside the vocabulary. Skill ids stay (public Tree ids). The runbook paragraph now lists exactly what the file contains. Test: a product-driven run whose goal, gap queries, acceptance command, report output, incident packet, answer and summon query all carry a marker string gives 13 of 13, and neither the text nor the JSON output contains the marker; the digests are where the text was; an unknown op naming the marker is rejected by digest. The other free text found by the audit is listed in the handoff.
2. **nit: `scripts/proof-check.mjs:2000`, resume session id.** The reviewer asked whether a resumed log carries a new `sessionId`, which would make the resume step always MISSING.
   **Disposition: NO CHANGE, with evidence.** The orchestrator checked 11 real resumed Claude Code 2.1.330 Haiku session logs from U7/U7H, read-only: each keeps one `sessionId` in one file, and the `SessionStart:resume` record carries that same id. Resume does not change the session id; `--fork-session` is a different session by design. (The `sessionId` in `REWRITTEN_FIELDS` covers copies of records across files, seen only across different sessions on this machine; it is not the resume case.)
3. **nit: `test/ultra-proof-gate.test.ts:86`, the copy gate switches off on PROOF.md's verdict line alone.**
   **Disposition: FOLLOW-UP, Phase 2.** When PROOF.md lands, the gate must also re-verify a recorded checker output (commit, trace hash and verdict). Until then the gate is a tripwire, not a proof check; the handoff says so.
4. **nit: `scripts/proof-check.mjs:1675`, the invoke step.** It passes on an accepted open followed by recon and propose; it does not read the person's `/skill-ultra` prompt or check the goal.
   **Disposition: FOLLOW-UP, Phase 2.** PROOF.md must state exactly what the step checked. If Phase 2 shows the check is weaker than the plan's §8 wording, the step either gets the stronger check or is renamed with the founder's agreement.
5. **nit: `scripts/proof-check.mjs:1701`, the envelope step.** It passes on the first accepted `next` with a unit after approval; it does not compare the work with the charter's limits or manifest.
   **Disposition: FOLLOW-UP, Phase 2,** on the same terms as 4.
