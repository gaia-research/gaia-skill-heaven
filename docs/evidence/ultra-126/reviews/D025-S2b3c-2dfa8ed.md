# Review D025-S2b3c-2dfa8ed

- **Gate:** D-025 full-scope Terra review, slice S2b3c (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p25`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`  
**Verdict:** WITHDRAWN  
**Blocking findings:** no

## Findings

The earlier finding treated a planner’s broad shorthand as a literal ban on every occurrence in third-party data. The founder’s FD-6 ruling is about the campaign’s vocabulary, not editing evidence prose in a vendored mirror:

- The FD-6 row calls it **“Vocabulary”** and says **“‘ratify’ becomes ‘decisions’, naming kept open”** (`docs/plans/2026-11-15-skill-ultra-campaign-126.md:136`).
- The founder’s note says **“ratify -> change to decisions, im suggesting this naming will be kept open since ratify is a strong word”** (`:154–155`).
- The planner’s reading specifies the **“working name for the step and the state where the person approves, amends or declines a proposed charter”** and the operator verb `decide`, then states **“‘Ratify’ appears nowhere in shipped copy or code”** (`:174–179`). COMMON repeats that broad sentence but immediately refers to state/verb names (`docs/evidence/ultra-126/briefs/COMMON.md:21–22`).

The broad wording is worth recognizing, but its source and immediate context do not support extending the founder’s naming decision to quoted third-party evidence. The Arbor cache is documented as a byte-for-byte copy of `gaia-research/gaia-skill-tree` at a pinned revision; its provenance records hashes of the cached files, and the parity test checks those bytes. The record filenames are **not hashes of the JSON file bytes**: they are subject content pins used for the index/runtime join, while provenance separately pins the JSON bytes. The real-record test reads that subject pin from the index and tests the content-pinned join. Editing the mirror locally would therefore damage its stated provenance rather than repair campaign vocabulary.

The two distinct matching passages do not instruct the product user to ratify anything or assert that someone approved a Skill Ultra decision. One describes a hypothetical acquiescent user who can “ratify the agent’s own plan”; the other explicitly says a ruling **“does not ratify this claim’s text.”** Separately, `origin/main` already contains `ratif` matches in packages outside this mirror.

No repair is required for the withdrawn finding.

## Verification Limits

This was a source and local Git review; I did not run tests or independently fetch the upstream Arbor revision. I checked one runtime JSON’s file hash against its filename and provenance, and inspected the tests’ pinning logic rather than recomputing every cached digest.

Commands run:

- `git rev-parse HEAD`
- `grep -n -i ratif docs/plans/2026-11-15-skill-ultra-campaign-126.md` and `sed -n '128,185p'` on that file
- `grep -n -i ratif docs/evidence/ultra-126/briefs/COMMON.md` and `sed -n '17,25p'` on that file
- `grep -rhoi '.\{80\}ratif.\{60\}' plugins/skill-heaven/data/arbor | sort | uniq -c`
- `git log -1 --format='%H%n%B' e0cae2e`
- `cat` on Arbor `provenance.json` and the two named Arbor tests
- `git grep -il ratif origin/main -- plugins packages`
- `shasum -a 256` and `grep -in ratif` on one runtime record
