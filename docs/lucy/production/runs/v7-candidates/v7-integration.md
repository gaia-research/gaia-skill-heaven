# Lucy v7 — integration receipt, 2026-12-28 (Manila)

Tracking #456, draft PR #457. Zero B, Heaven B and Ultra C on the live stage. **Marco approved the look of Zero, Heaven and Ultra, and the retake of the inner pages' pictures, on 28 December. Not merged, not deployed.** No image was generated in this run. Hell is untouched: `git diff origin/main` shows no Hell file, and her rendered picture has 0 differing pixels against `main` (at rest, two framings, five moments).

## Sources
| Archive | SHA-256 | Check |
| --- | --- | --- |
| Lucy-v7-selected-masters-and-aura.zip | `d1b6b303…dc50` | pinned in `lucy-v7-restore-selected.py`, every member verified |
| Aura A / B / C, split by the owner | `1f574774…0e55` / `f44a0d09…fce9` / `d3013233…582a` | each with its own `SHA256.json` |

Raw PNGs and mattes stay in the ignored workbench; `backup-lucy-pngs.sh` ran after the restore. Generators of v6 (flow, relief, blink, wings, anatomy gate): private `gaia-research/lucy-3d@ba54ef6`, read only, nothing copied.

## Export: the decoded hidden-RGB failure
**Cause.** Lossy WebP cannot store "exactly zero" beside paint. Every shipped file fails that check when it is asked of a lossy decode: v5 has 350k to 673k such pixels, v6 32k to 101k at full strength. The guard's zero belongs to the lossless picture that goes into the encoder.

**What was done.** `lucy-matte-guard.py` is unchanged. It runs whole, twice: on the encoder's master (hidden RGB exactly 0), and on the decoded file in the form in which it is drawn (the stage uploads premultiplied, browsers composite premultiplied, so colour under alpha 0 cannot reach a screen). Two checks were *added* for what the codec itself does: residue past one 16 px block at most 4 of 255 and none past 64 px, and a bound on her half-transparent rim. The first of them refused a file at once: `cwebp` without `-exact` had repainted empty blocks 485 px away from her. The export now uses `-exact`. My first limit for that check, a plain 26 px, was wrong about how VP8 predicts blocks and was replaced after measuring (60 pixels at 1 of 255 lay beyond 24 px).

A second stop was v5's repair loop: it corrects single pixels, while WebP keeps one colour per 2 × 2. The correction now covers the block, with v5's own detector and thresholds. RGB only.

Alpha is byte-identical to the resampled master in every file, so the approved silhouettes are unchanged.

| File | v6 | v7 | |
| --- | ---: | ---: | ---: |
| glass-ultra.fpk | 65,287 | 64,800 | -487 |
| lucy-heaven-eyes.webp | 132,930 | 153,906 | +20,976 |
| lucy-heaven-flow.webp | 21,180 | 21,770 | +590 |
| lucy-heaven-lids.webp | 16,514 | 15,022 | -1,492 |
| lucy-heaven-relief.webp | 25,248 | 25,134 | -114 |
| lucy-heaven-s.webp | 225,140 | 227,190 | +2,050 |
| lucy-heaven.webp | 403,664 | 402,356 | -1,308 |
| lucy-ultra-aura.webp | 0 | 79,758 | +79,758 |
| lucy-ultra-flow.webp | 22,456 | 23,606 | +1,150 |
| lucy-ultra-lids.webp | 11,116 | 6,264 | -4,852 |
| lucy-ultra-limbs.webp | 0 | 3,872 | +3,872 |
| lucy-ultra-relief.webp | 20,196 | 22,766 | +2,570 |
| lucy-ultra-s.webp | 199,444 | 241,078 | +41,634 |
| lucy-ultra.webp | 355,128 | 423,808 | +68,680 |
| lucy-zero-flow.webp | 13,538 | 16,292 | +2,754 |
| lucy-zero-relief.webp | 27,518 | 32,346 | +4,828 |
| lucy-zero-s.webp | 210,434 | 211,222 | +788 |
| lucy-zero.webp | 365,846 | 362,572 | -3,274 |
| **whole folder** | 2,869,800 | 3,087,923 | +218,123 |

Export evidence, quality 88, `cwebp` 1.6.0, all checks pass:

| File | Size (as v6) | SHA-256 | hidden RGB px | strongest past a block | farthest, px | rim error mean / p99 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| zero | 1617 × 2160 | `f3cfb831baf9` | 62,520 | 3 | 32.45 | 1.853 / 11.624 |
| zero-s | 1078 × 1440 | `3e236bee0d66` | 37,081 | 3 | 21.26 | 2.644 / 18.915 |
| heaven | 1617 × 2160 | `4b0853b93b01` | 95,375 | 3 | 38.63 | 1.787 / 11.624 |
| heaven-s | 1078 × 1440 | `bc94f9ad8d7d` | 56,579 | 3 | 34.0 | 2.408 / 17.376 |
| ultra | 1531 × 2160 | `8b12be9a7456` | 61,329 | 3 | 32.45 | 1.534 / 9.412 |
| ultra-s | 1020 × 1440 | `d58c70dfd013` | 40,086 | 3 | 21.93 | 2.024 / 13.341 |


## Ultra and the fixed-length mannequin: PASS
The two earlier fits failed (worst wrist 36.5 and 59, limit 34). The readings were the reason, not the painting:
- **Wrist.** The points sat on the hem of the cuff. The cuff lies on the forearm; the painted wrist is the narrowing some 25 px further down.
- **Scale.** She was forced to v6's stage width of 0.96. A new pose has no reason to inherit it. The gate's own rule for a picture that never stood on our stage is to find the size at which the skeleton fits.

**A third point the numbers did not show.** With wrist and scale corrected the gate passed, but the overlay had the pelvis twisted out beside her hips: no hip had been read, so nothing held it. The gate's own rule calls that a fault even when the numbers pass. Both hips were then read where the thighs leave the skirt, which makes the test stricter, and everything was solved again. The skeleton now lies inside her.

Same rig, same limits (17 mean, 34 worst), ten tries. Two readings of the painting, the second with ankles taken from both malleoli and without the heels, which this view hides. The third column is the crossing at the start of her entrance: the same landmarks carried round shoulder 16°, elbow 40° and wrist 5°.

| Stage width | at rest, first reading | at rest, second reading | the crossing |
| --- | --- | --- | --- |
| 0.86 | 14 / 29 (shoulder_L) PASS | 13 / 28 (hip_L) PASS | 9 / 18 (little_L) PASS |
| **0.88 (used)** | 14 / 28 (shoulder_L) PASS | 14 / 27 (little_L) PASS | 14 / 33 (hip_L) PASS |
| 0.90 | 17 / 32 (shoulder_L) FAIL | 13 / 29 (hip_L) PASS | 18 / 61 (knee_L) FAIL |

At 0.90 it is at its edge; 0.88 is what the page uses. Face, effort, spine and build pass throughout. The painting was not altered, and bones keep their lengths by construction (a test says so). The gate does not see fingers: both grips were looked at enlarged, wrist, hilt and guard join, thumb and fingers close round the wrap. [Overlay](v7-ultra-rig.webp), [all numbers, the earlier fits included](v7-ultra-rig.json).

## What was fitted
| | Zero B | Heaven B | Ultra C |
| --- | --- | --- | --- |
| Hair, hem, ribbon (flow) | re-read: outer strands and the new pendant | re-read: side lock, bow, hem | new |
| Relief | measured on the new painting | same | same |
| Lids | closed eyes, none | v6's painted lids, registered (0.92), matched to the new skin | her own closed eye, mirrored, tear removed |
| Close-up eyes | none | the approved plate, with the colour change of the repaint measured on her face (registered 0.98) | none |
| Place, face, camera | v6's, checked | v6's, checked | new |

Zero's wash (#455) is untouched, in shader, CSS and test. Marco, 28 December: her white clipping is the point of the filter; the lower lock stays as it is.

## Ultra's entrance
`stage/crown.ts` (time), `stage/aura.ts` (smoke), one mask for her arms. Crossed blades, the world cut open along them from the point where they cross, the fling, light down the steel, smoke through all three approved paintings (C as she arrives, between A and B at rest, up again when light passes through the glass), the camera thrown back, the glass unfolding coverts first. Wings: the site's own drawings, generated square behind her upright back. The canon's diamond in her open eye is lit by the stage, because the painting has a round light there.

## Checks on the final code
| | |
| --- | --- |
| typecheck, site build | pass |
| `vitest`, whole repository | 3,261 passed, 29 skipped, 1 failed: `agent-plugin-installer › uninstalls an older install without git`. It fails the same way on clean `main` in this container, which wraps `rm`. The front page file was run again on the final code: 50 of 50 |
| `e2e:front` | 127 of 127. One check was corrected: it counted her smoke as a second picture. It now counts it by itself, and a new one makes sure it is fetched with Ultra and not before |
| `e2e:pages` | 223 passed, 1 failed under load ("reaching for a door … fetches what is behind it"); that group alone: 19 of 19. An earlier run failed two other checks under load, and both passed alone |
| Hell | files, index line and picture identical to `main` |
| By eye | eleven scenes on desktop and phone, cuts into and out of Ultra from every state, blink, lean, low tier, less motion, no WebGL |

All of it is headless Chromium with a software renderer. **No real phone and no real graphics card has shown this yet.** In that renderer a resting frame of Ultra costs 2.0 times (four readings, idle machine: 114 to 117 ms against 57 to 60) of a v6 frame; Heaven and Hell cost what they did. The stage steps down a tier by itself when frames are late, and the lowest tier leaves out the smoke in front of the steel.

**Inner pages.** With Marco's permission the 21 pictures of Zero, Heaven and Ultra in `assets/shots` were taken again with `scripts/shoot.mjs` (2,310,348 to 2,361,554 bytes for the folder, +51,206). Hell was shot along as a control: all three came back byte for byte as they were, and her files were not replaced. The loose glass was not touched. Ultra's camera, face size and alt text follow the new painting. `e2e:pages` on them: 223 of 224 while other work was running; the group of the one that failed ("with motion, the old world stays under the cut", a look at a cut that lasts a fraction of a second) then passed four times out of four on an idle machine.

Pictures: [desktop, v6 and v7](v7-stage-desktop.webp) · [phone, every scene](v7-stage-phone.webp) · [the entrance](v7-ultra-entrance.webp) · [blink and lean](v7-blink-and-lean.webp) · [rig](v7-ultra-rig.webp)

Reproduce: `lucy-v7-restore-selected.py` → `lucy-v7-overkill-export.py` → `lucy-v7-fit-parts.py` → `lucy-v7-ultra-parts.py` → `lucy-v7-pack.py`.
