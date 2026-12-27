# GEN-V7-ULTRA-B — Lucy v7 ultra candidate B

Status: generated, RAW MATTE GATE FAILED; no promotion permitted pending Marco's selection. One native ChatGPT/Codex image edit call maximum; no replacements or retries. Model: GPT Image 2.6 (`gpt-image-2.6`), owner verified the native route on 2026-12-28; tool does not expose model ID or quality tier. No precision variant selected. Higgsfield was queried read-only, not used for generation.

Baseline: `bf0f0a77fc4faf8e97bb89238283a214ea522fef` (main); tracking #456. #455 open at preflight. No Hell generation.

## Reference inputs in order
- `packages/site/src/front/pack-v6/lucy-ultra.webp`
- `packages/site/src/assets/lucy/v5/masters/lucy-zero.png`
- `packages/site/src/assets/lucy/v5/delivery/lucy-zero.webp`
- `packages/site/src/assets/lucy/authority/lucy-character-sheet-master.png`
- `packages/site/src/assets/lucy/authority/lucy-original-reference.jpg`
- `docs/lucy/authority/LUCY_CANONICAL_CHARACTER_SHEET.md`, `docs/lucy/authority/lucy-canon.json`, `docs/lucy/production/ASSET_PRODUCTION_PLAN.md` (read).

## Exact prompt

Edit image reference 1 in place, not a new composition. This is the repaint of an existing original character painting for a 2D stage with precisely registered hair motion and camera: trace the v6 silhouette, coordinates, proportions, facial geometry, pose, every hair lock, hands, legs, feet, katana geometry and placement, garment hems and pleats, and all existing local effects. Preserve the whole original canvas including its transparent margins; absolutely no recrop, zoom, reframing, rotation, or change of figure size. Reference 2 is the UNFILTERED v5 Zero painting, reference 3 its WebP delivery: use ONLY their material/rendering technique, not their pose, anatomy, costume fit, hand placement, background glow or silhouette. Reference 4 is the canonical character sheet; reference 5 the original skin and optical-render reference. Those two are identity authority. Lucy is one young adult woman with the same slender canonical anime proportions, silver-white shoulder-length hair (active locks stretched by optical airflow), dark Japanese sailor uniform, prismatic ribbon, bare feet, quiet distant expression, real steel katana(s) with dark wraps and restrained brass hardware. Render tasteful original anime key art matching v5: clean deliberate dark navy shadow masses, smooth porcelain skin with pink/cyan optical bounce and elegant sharp highlight transitions, fine deliberate tapered linework rather than scratchy noisy textures, deep jewel-like blues, luminous narrow crisp white rim glints, controlled brilliant prismatic planes, subtle color refraction. Make cloth beautifully rendered with clean sculptural shadow shapes and mostly matte deep navy, realistic steel reflections. No photoreal human, no 3D mannequin, no overpainted airbrush fog, no grain, no text/watermark/signature/border. No new jewelry, armor, crown, scenery, background, extra props, wing geometry or shards; the stage draws its glass wings as separate immutable assets. Preserve intrinsic blade light and ribbon/hair refraction in the v6 artwork. Genuine transparent PNG with clean straight alpha, not a checker graphic. If true alpha cannot be produced, use ONLY perfectly flat pure #00FF00 chroma field with no green bounce or tint anywhere; never opaque black, white, gray or checkerboard. No new diffuse halo; no fringe. Match v6 canvas aspect ratio, exact existing margins, and pose.

ULTRA: match v6 decisive diagonal fall with raised sword to upper right and lowered sword to lower left, matching dark wrapped handles and brass guards, exact luminous gold blade shapes and tips, original crossed legs and foot position, same flowing upward silver-white hair with controlled exclusive gold interference and blue/pink spectral edge, one open gold diamond eye and opposite closed eye with one vivid red tear. Two katanas exactly; no added weapons or shortened blades; never invert. REQUIRED anatomical correction only within torso: reconstruct the chest/ribcage, tilted waist and pelvis as one plausible connected adult skeleton; align the visible navel to the projected abdominal midline, descending the center of the ribcage and connecting to the pelvis and waistband in the same three-quarter foreshortening, rather than drifting left of the torso axis. Fix the waist contour as little as required; keep shoulders, hips, hands, sword angles, hair shapes, leg geometry, uniform design, and outside silhouette as nearly identical as possible. No enlarged or sexualized anatomy. The stage draws glass wings; do not add them.

Priority B — rendering-first within locked registration: preserve v6 outlines and identical placement; recreate the distinct v5 clean deep-shadow/highlight planes, delicate dark line-art in the face, sapphire/navy cloth and crystalline reflective hair with carefully separated light/dark zones, while allowing only tiny corrections to intrinsic contour detail (and Ultra's required torso repair). Do not introduce new forms.

Return a single full-canvas isolated repaint; not a collage, comparison, or character sheet.

## Output and gates
- Raw: `packages/site/assets/workbench/lucy/GEN-V7-ULTRA-B/raw.png` (generated; SHA-256 below).
- One generation call completed; no retry. Raw RGBA PNG: 1056 × 1489, 906,249 bytes.
- Raw SHA-256: `0a3a545a71acd03b27bb0664f8a42711cd2e1bd7b7b1578494d75c89894aab5a`; as-is backup SHA match: True.
- V6 input SHA-256: `89582a75b688cc938c1ce80a9675d5f2a61de97f9b9c0912128af50a45e19941`; original canvas 1531 × 2160.
- Equal normalized-canvas comparison, alpha ≥192, no translation/registration fit: IoU 90.00%; bbox Δ percentage points (left, top, right, bottom) [-0.392, -0.88, 0.719, 0.092]; centroid Δ pp (x,y) [0.181, -0.432].
- Canonical matte guard: FAIL (`has_opaque_foreground, foreground_not_on_canvas_border, zero_strong_green_exterior_fringe, zero_strong_magenta_exterior_fringe, zero_strong_green_interior_boundary_spill`); `{'transparent_pixels': 1148434, 'opaque_pixels': 226, 'fractional_alpha_pixels': 423724, 'border_foreground_pixels': 186, 'strong_green_exterior_pixels': 36, 'strong_magenta_exterior_pixels': 1562, 'strong_green_interior_boundary_pixels': 25}`.
- Semantic occupancy: all declared regions passed; face alpha≥192 fraction 100.0%, median nonzero face alpha 253. Heaven/Ultra glass wings are source-external stage assets.
- Seven audit panels reviewed: white, black, mid-gray, light checker, dark checker, inverted RGB dark checker, raw alpha. Main features and limbs visible; raw edge halos/partial-alpha ghost pixels require deterministic cleanup. This is not a matte approval.
- Visual review: Recommended conditionally: visually coherent ribcage-to-hip/waist/navel alignment, both matching swords, gold eye and opposite closed red-tear eye. Gold lower hair more faithful, less magenta fringe than A. Blade thickness/opacity, hair patch and waist silhouette drift need refitting.
- Comparison: [side by side + alpha overlay](v7-candidates/ultra-comparison.webp) · [matte contact sheet](v7-candidates/ultra-matte-contact.webp) · [numeric evidence](v7-candidates/metrics.json).
- Production outputs and matte/overkill export: blocked behind owner selection.

- Semantic instrumentation correction: the initial upper-sword test box contained only 9% alpha≥128 in v6 itself; it was incorrectly placed. Corrected using v6-only occupancy, and declared a second lower-blade region. Both now pass; all other strict matte failures remain. No rerender.
