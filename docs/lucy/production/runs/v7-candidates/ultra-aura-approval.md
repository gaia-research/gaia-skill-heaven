# Ultra C — three owner-authorized painted aura variants

Marco requested three alternative treatments after the first sword smoke was too soft. Additional aura on Lucy is welcome; actual glass wings must have negative space and Opus manages their design. This is a separate VFX selection, **not** another character-painting candidate. All use the identical, already owner-selected Ultra C figure. Exactly three named native image generation calls, producing independent transparent aura, no reroll and no model fallback. Deterministic rough layout cues precede the final generated effect (not alternate character candidates). Inputs and exact prompts in GEN-V7-ULTRA-AURA-A/B/C.

![Comparison](ultra-c-aura-painted-comparison.webp)

| Variant | Design | Review |
|---|---|---|
| A — Ember Veil | Restrained blade-close smoke, sharp golden veins and a few tiny curls. Some edges are still ribbon-like, but far from her hair. | [Full portrait](ultra-c-aura-painted-a.webp) |
| B — Solar Bloom | Layered inward/outward curling smoke, fuller than A, with deliberate gaps and luminous interior. | [Full portrait](ultra-c-aura-painted-b.webp) |
| C — Golden Tempest | Boldest, asymmetrical full-volume gold smoke with energetic details and lower-body aura, clear upper flanks. | [Full portrait](ultra-c-aura-painted-c.webp) |

**Recommendation: C**, pending Marco's choice. The current site's `packages/site/src/assets/shots/ultra-wide.webp` shows a wide fan of angular glass behind the upper body and head. None of the new smoke layers has any visible pixel in the top 535 px of the native 1056 × 1489 canvas, leaving a generous clear crown/upper-flank region. The lower aura intentionally occupies more space on C. This is a reference design, not a validated live stage composition; Opus may animate, resize, reframe, split and reposition the glass and the smoke in depth, while keeping these effects visually distinct.

Source PNGs remain in ignored `packages/site/assets/workbench/lucy/GEN-V7-ULTRA-C/aura-painted/{a,b,c}/`: immutable `raw.png`, cleaned aligned alpha `aura.png`, and visual `composite.png`. All 255,168 opaque pixels of the approved Ultra C source figure are unchanged across each composite. Canonical strict matte checks for all three composites pass. Cropped source-edge portions could not be recovered; standalone aura uses deliberate semitransparency rather than an opaque core. Generated native dimensions differ slightly, so the fit parameters and alpha shaping are recorded per variant. No blur added, no source figure recoloring. [Measurements and per-output hashes](ultra-c-aura-painted-report.json). Separate alpha layer is what Opus should use, not the black-background review WebP. As-is PNG backup ran (349 PNGs).

Private owner checkpoint ZIP: `Lucy-Ultra-aura-ABC-layers.zip` in ChatGPT Library, containing the raw, cleaned, composite, comparison and prompt for each variant. No raw/high-resolution workspace committed.

## Opus integration direction

Full animation design freedom on Ultra: new cinematic reveal, choreography, camera, sword movement, glass shard wings, sparks, impact frames and stage lighting. Preserve Lucy's canonical face, eye states, costume, two swords and approved anatomical silhouette; fix wrist/arm rig mismatch against canonical fixed-length rig. The glass fan can be retimed or repositioned to make room for the chosen aura; it must still read as the distinct angular glass identity shown on the website. Separate sword-linked smoke into effect layers or particles, allow broader aura behind Lucy, and keep the glass and sword shapes readable. Keep existing Hell assets and behavior untouched, preserve Zero and Heaven behavior with art refits, and require final visual sign-off. No final aura chosen, no runtime edits, no merge or deployment.

Export checkpoint: CPU Ultra run reached 16x collapse and encoded large WebP, then failed decoded hidden-RGB matte check. It stopped before Zero/Heaven and before any shipping WebP promotion. Do not weaken guard; resolve exact lossy codec hidden-RGB behavior and verify unchanged canonical alpha. Baseline typecheck/build passed; repository tests 3223 passed, 14 failed, 32 skipped; both browser suites lacked Chromium. Complete stage E2E on compatible platform after integration.

## Owner decision — 2026-12-28

Marco approved **all three** isolated Ultra aura variants: A (Ember Veil), B (Solar Bloom), and C (Golden Tempest). This supersedes the earlier single-variant selection gate. Opus may use any or all three as animation reference/key states, animate intermediate states, crossfade or morph their effect density and luminous folds, or devise a continuous sword-emitted aura treatment. A restrained → B blooming → C tempest progression is an optional design suggestion, not mandatory choreography. Keep smoke and glass wings separately readable, preserve the approved Ultra C figure and two swords, and retain negative space for the angular glass-wing fan. The separate aligned RGBA effect layers are in `Lucy-Ultra-aura-ABC-layers.zip`. Approval is for the three effect designs, not a waiver of the remaining rig, export, live browser, visual and deployment gates. No additional image generation is requested.

### Verified Google Drive handoff — 2026-12-28

Both original ZIPs are attached to Marco's private shared [Lucy image set (upload here)](https://drive.google.com/drive/folders/1YhF1_Nq3q5Oy2yHxIl7sy72wJogURxMK) folder. Personal and Favor accounts have access via existing inherited permissions; no access settings changed.

- [Lucy-v7-selected-masters-and-aura.zip](https://drive.google.com/file/d/159Om5SOYlu_7tNJCtRJS5e246lX_CVHS/view?usp=drivesdk) — 6838179 bytes; SHA-256 `d1b6b3035cdbdd2ee733eecde710881c9ee67d64cb25183a90c95f13ef01dc50`.
- [Lucy-Ultra-aura-ABC-layers.zip](https://drive.google.com/file/d/1dE4zcnIQg5-4jXfwKPXhrZcm2AbN3BZA/view?usp=drivesdk) — 12224423 bytes; SHA-256 `fe67a904bd94701ad790d9fa4ac841b4e02d114b04fb4156c168bf70ad82c85e`.

Drive metadata checksums match the saved original bytes exactly. Download the master archive and all three independent aura-layer options for Opus; restore the source checkpoint using the checked-in restore script. This does not authorize merge or deployment.

### 10 MB per-attachment limit — preferred Opus downloads

Marco requested independent chunks below 10 MB. Use the existing [selected-master archive](https://drive.google.com/file/d/159Om5SOYlu_7tNJCtRJS5e246lX_CVHS/view?usp=drivesdk) (6,838,179 bytes), plus the three separate aura ZIPs below **instead of the 12.2 MB combined aura archive**, which is retained for provenance. Each chunk contains the corresponding unchanged original raw, aligned RGBA aura, composite, preview, receipt, shared review artifacts and subset SHA-256 manifest; extract each normally, no binary concatenation required. Their contents cover every entry in the original combined manifest, with common review files duplicated intentionally.

- [Lucy-Ultra-aura-A-Ember-Veil.zip](https://drive.google.com/file/d/14RgRV9jyoEV6_PMLrNfM8YXFli32qEjX/view?usp=drivesdk) — 2848719 bytes; SHA-256 `1f5747748f0cbd703f4f63bad4a7b2335cbe6519f627f7475a84799f2f270e55`.
- [Lucy-Ultra-aura-B-Solar-Bloom.zip](https://drive.google.com/file/d/1TFhHowtUtMYPS63cmq6PHkxgeZGoyw1b/view?usp=drivesdk) — 4794178 bytes; SHA-256 `f44a0d09ab66a973ce4747f379ed8e184ce249fd57b06892af8db3003b39fce9`.
- [Lucy-Ultra-aura-C-Golden-Tempest.zip](https://drive.google.com/file/d/1BIUeQTiH8O6qogwTW0Cn9Y7huzC3nlx7/view?usp=drivesdk) — 5040953 bytes; SHA-256 `d301323320564c916d701e1788cb1da065f5c3f3acc352bb0c3b440065c7582a`.

All are below 10,000,000 bytes, valid standalone ZIPs, Drive checksums match the locally verified original-member bytes, and the private shared folder's existing permissions are retained.
