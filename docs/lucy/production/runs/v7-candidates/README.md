# Lucy v7 — candidate gate (2026-12-28)

Tracking #456. Baseline main `bf0f0a77fc4faf8e97bb89238283a214ea522fef`. #455 remains open at preflight. No code, runtime art, animation, glass pack, sword-on-line, or Hell asset has been modified.

Two frozen one-call edits per state (six total) using native ChatGPT image editing; Marco verified the route as GPT Image 2.6. No paid Higgsfield calls, no alternative model, no replacement render. Raw inputs are preserved in the ignored workbench and verified as-is backup; the six named raw PNGs and hash manifest are also retained in the owner's private checkpoint (not Git).

## Selection recommendation — conditional, not approval

| State | A mask IoU | B mask IoU | Recommendation |
| --- | ---: | ---: | --- |
| Zero | 94.66% | 95.13% | B — better registration and hair under wash; face still clips |
| Heaven | 74.06% | 86.11% | B — much better registration; refit hair/face/hand/lids |
| Ultra | 90.32% | 90.00% | B — corrected torso and less fringe; keep both blades |

IoU uses alpha >=192 in each v6 canvas after normalized resize, without shift/registration fit. Cyan is v6-only, magenta v7-only, gray overlap. All candidates have real alpha and pass semantic region occupancy, but every raw candidate fails the canonical matte guard (opacity floor, new boundary pixels, fringe and spill). None is eligible for promotion; deterministic cleanup and another guard pass are required only for the selected candidates. None has been enhanced, exported, installed, or claimed to pass.

- [Zero comparison](zero-comparison.webp) • [Zero matte evidence](zero-matte-contact.webp)
- [Heaven comparison](heaven-comparison.webp) • [Heaven matte evidence](heaven-matte-contact.webp)
- [Ultra comparison](ultra-comparison.webp) • [Ultra matte evidence](ultra-matte-contact.webp)
- [Numerical results](metrics.json) • candidate-specific prompts and outcomes in the six adjacent GEN-V7 receipts.

Zero's filter was simulated in raster space for candidate screening (not browser): v6 face/hair 94.76%/85.75% clipped white; B 91.38%/51.89%. It is better but the face still needs bounded tone work; preserve #455's exact filter and verify in actual browser after selection.

## Next gates

1. Owner selects A or B for each state (or declines the set).
2. Deterministic non-generative matte cleanup and Zero tone protection; canonical overkill export, exact v6 canvas, WebP variants, validated lossless alpha; report sizes.
3. Align flow/relief/lids/face/camera without changing behavior, restyle Heaven close-up eyes and lids. Keep original separate glass and line sword data; Hell byte-for-byte unchanged.
4. Desktop/mobile all states and scenes, cuts/blink/flow/pointer/reduced-motion/no-WebGL; typecheck/tests/build/e2e:front/e2e:pages. Obtain permission before reshooting subpage stage images. Draft remains draft.

### Ultra-only follow-up — owner relaxed pose preservation
The owner asked for a base-mannequin anatomy check and allowed a new, front-facing Ultra pose with more golden smoke aura. See [anatomy review and Opus handoff](ultra-anatomy-review.md), [v6/A/B rig reprojections](ultra-rig-reprojection.webp), and [front + side canonical mannequin guide](ultra-front-mannequin-guide.webp). A has an unresolved foot-laterality concern despite its numerical fit; B remains the preferred v6-like alternative. C is a single remaining candidate slot, not generated or selected. No change to any other state or animation.

### Selection and sword-originated aura (2026-12-28)
Owner selected **Zero B, Heaven B, Ultra C**. Ultra C is a new front-facing painting with two swords, and Opus owns its new animation. Owner then requested smokier, sword-originated aura rather than hair-like ribbons. No fourth generation was made. See [selected art and handoff](v7-selected-handoff.md), [Ultra C black preview](ultra-c-black-preview.webp), [aura alternatives](ultra-c-aura-review.webp), [sword-haze preview](ultra-c-sword-haze-preview.webp), and [matte results](selected-matte-review.json). The isolated C figure and haze are deliberately separate. All candidate source mattes pass after cleanup; Ultra C independent full-rig fit still fails, so its runtime use is blocked. Owner visual approval of C does not waive anatomy and browser gates.

### Three painted Ultra aura alternatives
Marco requested three new VFX-only variants, permitted additional aura on Lucy, and reserved glass-wing placement for Opus. [Comparison and recommendation](ultra-aura-approval.md): C recommended, not yet selected. Exactly three isolated aura generation calls (not character rerolls). All three source composites pass strict matte checks. Approved figure intact, runtime unchanged.

### Owner decision: all three aura variants approved
Marco approved A, B and C; Opus may use them all or animate the intermediate states. Previous selection-pending text is superseded for the aura only. See [updated approval and animation direction](ultra-aura-approval.md). The runtime, anatomy/export gates and final visual sign-off remain unchanged.

### On the stage (2026-12-28)
Zero B, Heaven B and Ultra C are exported, fitted and on the draft branch. Marco approved the look and the retake of the inner pages' pictures the same day; merging is a separate word. The open gates named above are closed: the export's matte failure, Ultra's fit to the fixed-length mannequin, and the browser checks. See the [integration receipt](v7-integration.md).
