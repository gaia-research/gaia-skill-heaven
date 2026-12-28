# GEN-V7-ZERO-B — Lucy v7 zero candidate B

Status: generated, RAW MATTE GATE FAILED; no promotion permitted pending Marco's selection. One native ChatGPT/Codex image edit call maximum; no replacements or retries. Model: GPT Image 2.6 (`gpt-image-2.6`), owner verified the native route on 2026-12-28; tool does not expose model ID or quality tier. No precision variant selected. Higgsfield was queried read-only, not used for generation.

Baseline: `bf0f0a77fc4faf8e97bb89238283a214ea522fef` (main); tracking #456. #455 open at preflight. No Hell generation.

## Reference inputs in order
- `packages/site/src/front/pack-v6/lucy-zero.webp`
- `packages/site/src/assets/lucy/v5/masters/lucy-zero.png`
- `packages/site/src/assets/lucy/v5/delivery/lucy-zero.webp`
- `packages/site/src/assets/lucy/authority/lucy-character-sheet-master.png`
- `packages/site/src/assets/lucy/authority/lucy-original-reference.jpg`
- `docs/lucy/authority/LUCY_CANONICAL_CHARACTER_SHEET.md`, `docs/lucy/authority/lucy-canon.json`, `docs/lucy/production/ASSET_PRODUCTION_PLAN.md` (read).

## Exact prompt

Edit image reference 1 in place, not a new composition. This is the repaint of an existing original character painting for a 2D stage with precisely registered hair motion and camera: trace the v6 silhouette, coordinates, proportions, facial geometry, pose, every hair lock, hands, legs, feet, katana geometry and placement, garment hems and pleats, and all existing local effects. Preserve the whole original canvas including its transparent margins; absolutely no recrop, zoom, reframing, rotation, or change of figure size. Reference 2 is the UNFILTERED v5 Zero painting, reference 3 its WebP delivery: use ONLY their material/rendering technique, not their pose, anatomy, costume fit, hand placement, background glow or silhouette. Reference 4 is the canonical character sheet; reference 5 the original skin and optical-render reference. Those two are identity authority. Lucy is one young adult woman with the same slender canonical anime proportions, silver-white shoulder-length hair (active locks stretched by optical airflow), dark Japanese sailor uniform, prismatic ribbon, bare feet, quiet distant expression, real steel katana(s) with dark wraps and restrained brass hardware. Render tasteful original anime key art matching v5: clean deliberate dark navy shadow masses, smooth porcelain skin with pink/cyan optical bounce and elegant sharp highlight transitions, fine deliberate tapered linework rather than scratchy noisy textures, deep jewel-like blues, luminous narrow crisp white rim glints, controlled brilliant prismatic planes, subtle color refraction. Make cloth beautifully rendered with clean sculptural shadow shapes and mostly matte deep navy, realistic steel reflections. No photoreal human, no 3D mannequin, no overpainted airbrush fog, no grain, no text/watermark/signature/border. No new jewelry, armor, crown, scenery, background, extra props, wing geometry or shards; the stage draws its glass wings as separate immutable assets. Preserve intrinsic blade light and ribbon/hair refraction in the v6 artwork. Genuine transparent PNG with clean straight alpha, not a checker graphic. If true alpha cannot be produced, use ONLY perfectly flat pure #00FF00 chroma field with no green bounce or tint anywhere; never opaque black, white, gray or checkerboard. No new diffuse halo; no fringe. Match v6 canvas aspect ratio, exact existing margins, and pose.

ZERO: the exact kneeling seiza/zen pose and v6 silhouette: both gently closed eyes, head tilt and face placement identical; naturally weighted shoulder-length quiet hair; left hand on the dark wrapped katana handle, right hand on the saya with short exposed blue-reflecting steel; knees and feet folded exactly as v6. Exactly one katana. Bring back v5 material finish WITHOUT using v5's proportions, pose, sword direction, or hand positions. Remove no genuine v6 subject details; no wings, glass shards, debris, aura or background. Keep hair and face tonal structure deliberately strong enough that a later CSS grayscale(1) brightness(1.55) contrast(1.06) does not wash it out: retain dark lash lines, hair part, strand separations, eyebrows, nose and mouth, darker midtone masses on bangs/jaw/neck and subtle controlled cheek contour. Keep bright glints sparse and narrow. Do not bake in monochrome or the filter; deliver unfiltered color.

Priority B — rendering-first within locked registration: preserve v6 outlines and identical placement; recreate the distinct v5 clean deep-shadow/highlight planes, delicate dark line-art in the face, sapphire/navy cloth and crystalline reflective hair with carefully separated light/dark zones, while allowing only tiny corrections to intrinsic contour detail (and Ultra's required torso repair). Do not introduce new forms.

Return a single full-canvas isolated repaint; not a collage, comparison, or character sheet.

## Output and gates
- Raw: `packages/site/assets/workbench/lucy/GEN-V7-ZERO-B/raw.png` (generated; SHA-256 below).
- One generation call completed; no retry. Raw RGBA PNG: 1085 × 1449, 1,323,610 bytes.
- Raw SHA-256: `05113b9c280d24f370a873f39a754aaf1a2fbec0341f082c6b4c32504fdedac6`; as-is backup SHA match: True.
- V6 input SHA-256: `63b98ca62657094ce3d607dee317b19f5ab8365051fe4555155ade7f51ddb4fc`; original canvas 1617 × 2160.
- Equal normalized-canvas comparison, alpha ≥192, no translation/registration fit: IoU 95.13%; bbox Δ percentage points (left, top, right, bottom) [0.0, -0.463, 0.309, 0.093]; centroid Δ pp (x,y) [0.389, 0.377].
- Canonical matte guard: FAIL (`has_opaque_foreground, foreground_not_on_canvas_border, zero_strong_green_exterior_fringe, zero_strong_magenta_exterior_fringe, zero_strong_green_interior_boundary_spill`); `{'transparent_pixels': 859039, 'opaque_pixels': 405, 'fractional_alpha_pixels': 712721, 'border_foreground_pixels': 410, 'strong_green_exterior_pixels': 91, 'strong_magenta_exterior_pixels': 1263, 'strong_green_interior_boundary_pixels': 56}`.
- Semantic occupancy: all declared regions passed; face alpha≥192 fraction 100.0%, median nonzero face alpha 253. Heaven/Ultra glass wings are source-external stage assets.
- Seven audit panels reviewed: white, black, mid-gray, light checker, dark checker, inverted RGB dark checker, raw alpha. Main features and limbs visible; raw edge halos/partial-alpha ghost pixels require deterministic cleanup. This is not a matte approval.
- Visual review: Recommended conditionally: closest alpha mask overlap, stronger strand separations and dark fabric. Closed eyes and one katana preserved. Darker hair survives wash better, but face still clips. Existing sword tassel is more visible; no new glass wing or environment. Require bounded face midtone correction without changing stage filter.
- Comparison: [side by side + alpha overlay](v7-candidates/zero-comparison.webp) · [matte contact sheet](v7-candidates/zero-matte-contact.webp) · [numeric evidence](v7-candidates/metrics.json).
- Production outputs and matte/overkill export: blocked behind owner selection.

- Wash proxy (CSS luminance, brightness 1.55, contrast 1.06): v6 {'face-core': {'clipped_white_pct': 94.76, 'gray_std': 31.48, 'p10_p90': [255, 255]}, 'hair': {'clipped_white_pct': 85.75, 'gray_std': 12.36, 'p10_p90': [247, 255]}}; candidate {'face-core': {'clipped_white_pct': 91.38, 'gray_std': 45.27, 'p10_p90': [255, 255]}, 'hair': {'clipped_white_pct': 51.89, 'gray_std': 28.23, 'p10_p90': [197, 255]}}. This remains a blocker until the visible face detail is improved and verified in-browser.
