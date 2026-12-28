# Lucy v7 selected paintings — Opus handoff, 2026-12-28
Owner selected Zero B, Heaven B and Ultra C. Owner explicitly assigned Ultra animation rendering to Opus and requested golden smoke that blooms from the blades, rather than hair-like gold ribbons. No fourth image generation. Hell remains byte-for-byte unchanged.

## Alpha remediation
`scripts/assets/lucy-v7-matte-prepare.py` uses raw immutable native RGBA. Alpha <=2 clears low-level ghost noise, alpha >=250 restores nearly-solid foreground (maximum 5 on solid pixels), only the 3 px canvas border is cleared with a short 4 px fade. Selective strict measured-band despill removes only green and magenta outliers. Zero has a spatially bounded head/face luma compression, retaining tonal ordering and hue to avoid the #455 filter's white clipping (raster estimate: face 91.4% -> 0%, hair 51.9% -> 0%). The exact stage filter is untouched; #455 was still open at check. Raw and selected hashes/metrics and full marked semantic regions are in [selected-matte-review.json](selected-matte-review.json). Cleaned Zero, Heaven, original Ultra, isolated Ultra, and proposed haze composite each pass all strict raw matte checks without using a blanket native-prism exception.

## Ultra
![Original vs isolation vs sword haze](ultra-c-aura-review.webp)
[Full-size haze proposal](ultra-c-sword-haze-preview.webp). Current gold haze is a **design preview**; separate alpha layer, no baked rings, generated image not rerolled. Source figure separates the broad external ribbons using conservative manually traced limbs/steel/skirt and a blue/prism hair-core proximity mask. It retains original character RGB except matte correction. The separation cannot recover any pixels occluded by original ribbons; a small intrinsic golden edge glow remains, and hair can keep its prismatic flames. Haze is deterministic smooth sword-localized volumetric-looking density, behind the figure. Opus should animate the smoke as its own layer emitted from both blades and moving with the swords, not hair. Do not bake the haze into the base art.
 
### Anatomical gate
![First fixed-length rig projection](ultra-c-rig-fit.webp)
Pinned canonical rig from [previous review](ultra-anatomy-review.md). Actual C is narrower at knees than prior neutral front guide. Two independent sets of actual image landmarks tested against the same 320-bone rig. First fit: face RMS 6 (limit 11), body RMS ~17 and worst wrist R 36.5 (limit 34), effort 2.7 (limit 3.4), frontal spine/hips lean 1° (limit 27), no crossing as drawn. Second fit using blind reviewer estimates (elbows partially concealed by blouse): face RMS 6, body RMS 20, worst wrist L 59; effort 2.1; no crossing, torso coherent. Both full numerical gates FAIL. Raw visual fresh-eye review found no definite impossible anatomy, five delineated toes per foot with correctly medial halluces, continuous grips (digits partially occluded); long stylized shins and hidden hips/elbows limit precision. **Not anatomy-certified.** Do not force the rig by changing bone lengths or fit points. Opus should use C as identity/style and pose reference, match arms/grips to the fixed rig and independently verify final posed/rendered result. [First inputs/results](ultra-c-rig-fit.json), [independent inputs/results](ultra-c-rig-fit-independent.json).

## Integration boundary
Keep the active pack v6 until new paint and corresponding flow, relief, blink lids, eye close-up, face/camera anchors and stage alignment are ready together; no mismatched v6 animation for Ultra C. Preserve exact Hell assets, glass packs and sword on the line. No new page screenshots without Marco's permission. Formal desktop/mobile scene, cuts, blink, hair motion, lean, reduced motion/no-WebGL verification waits for compatible installed v7 pack. V6-v7 comparisons already recorded for Zero and Heaven; Ultra's new pose is approved as a departure. No merge or deployment.

## Selected silhouette drift (normalized v6 canvas, alpha >= 192)
No registration fitted; both figures independently resized to the actual v6 frame. Cyan = v6-only, magenta = selected v7-only, gray = both. Exact numbers in [selected-drift.json](selected-drift.json).

| State | Intersection over union | Centroid drift X/Y (percentage points) | Overlay |
| --- | --- | --- | --- |
| Zero B | 95.13% | +0.389 / +0.377 | [Side by side + alpha overlay](zero-selected-drift.webp) |
| Heaven B | 86.11% | +0.320 / -0.092 | [Side by side + alpha overlay](heaven-selected-drift.webp) |
| Ultra C (isolated figure) | 35.35% | +4.875 / -3.104 | [Side by side + alpha overlay](ultra-selected-drift.webp) |

Zero and Heaven still require local flow, relief, blink and anchor fits. Ultra is a deliberately new pose; the IoU is not a regression target for C and the v6 flow/lid maps cannot be reused blindly.

## Export checkpoint and verification
The selected-master handoff ZIP is available to Marco in ChatGPT Library as `Lucy-v7-selected-masters-and-aura.zip` (SHA256 manifest inside). Originals, selection mattes, and separate haze remain in ignored workbench; the full PNG backup succeeded. To reproduce, download the ZIP and use the checked-in restore tool (verifies the exact archive and each restored file, refuses overwrite, reinstalls the passing matte reports and semantic regions):

```sh
python scripts/assets/lucy-v7-restore-selected.py /path/to/Lucy-v7-selected-masters-and-aura.zip
bash scripts/assets/backup-lucy-pngs.sh
python scripts/assets/lucy-v7-overkill-export.py --states ultra zero heaven
```

Use pinned requirements, pinned model and cwebp 1.6.0. Python 3.12 was the available executor runtime (not the reference 3.11). The CPU neural run was started, but output has not passed WebP validation; do not publish unverified results. No final v7 byte-size delta can be claimed until decoded matte and alpha checks pass. Existing large/small byte baselines: Zero 365846/210434, Heaven 403664/225140, Ultra 355128/199444.

Checks of the unchanged v6 runtime: typecheck and site build passed; repository tests encountered failures in install/stdio/session test suites; both front and pages browser tests were blocked by the missing Chromium Headless Shell and the install download was unavailable in this environment. Therefore stage visual acceptance, eye close-up/lids alignment and the runtime pack/index update are pending. Hell, glass wings, sword on line, and all existing runtime assets are untouched. No page-stage reshoot without authorization.

## New aura approval gate
See [three painted aura alternatives](ultra-aura-approval.md). Marco permits additional aura around Ultra, provided the glass wings retain clear placement. Opus owns Ultra's cinematic design including wing deployment, with broad artistic freedom. The CPU overkill run finished neural luma processing and tiled collapse but failed decoded WebP hidden RGB; no final WebP is accepted. All three effect composites pass the strict source matte guard and preserve the figure. Await Marco's aura decision; no runtime changes.

### Owner-approved aura animation addendum — 2026-12-28

All three painted Ultra aura variants A/B/C are approved. Opus has full creative freedom to deploy any or all three, interpolate/animate their in-between states, or construct a continuous aura progression that responds to the new dual-katana choreography. Optional: A at rest, B charging, C at maximum intensity, with fluid transitions rather than abrupt asset swaps. This is nonprescriptive. Preserve separate glass-wing readability and the character canon, and maintain the final visual approval gate. Use the independent transparent effect layers in `Lucy-Ultra-aura-ABC-layers.zip`; see [owner approval and references](ultra-aura-approval.md). No further generation authorized by this decision; no merge or deployment.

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
