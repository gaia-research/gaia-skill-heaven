# Ultra v7 — anatomy review and forward-facing candidate C handoff
2026-12-28 (Asia/Manila). Issue #456, draft PR #457. Review only; no new generation, PNG master, runtime art, animation, glass, line sword, or Hell change.

## Canonical source and method

Owner requested safe mapping to the base mannequin and then explicitly relaxed the Ultra pose constraint: an anatomically sound new pose may face front, with stronger aura such as golden smoke. Zero and Heaven remain governed by the original brief; Hell stays untouched.

Pinned private source: `gaia-research/lucy-3d@ba54ef6e068437b6f0f31b90455aaea0afa7178a`, branch `astra/lucy-standalone-portrait`. Used its `.agents/skills/lucy-anatomy-gate/SKILL.md`, fresh-eyes protocol, `blender/lucy/anatomy.py`, `pose.py`, approved drawings, and actual assembled 320-bone rig. No private rig source or full mesh is copied to this repository. The v6 key landmarks are from the canonical anatomy data; the A/B face/body points were read in the raw 1056×1489 canvas using a pixel grid, with the original camera, depth/edge priors, uncertainties, and approved build ranges. The width cross-sections (except waistband) are v6-scaled priors checked against the repaints, not fully independent measurements; crown and hidden hip roots are estimated. The far little toe and lowered grip are not independently visible. Ten fixed-seed pose solve tries per image, 45 rounds; no canonical pass receipts modified. Error units are stage px, not raw-image px.

![Canonical fixed-bone fit: v6, A, B](ultra-rig-reprojection.webp)

| Numerical gate | v6 | A | B | Limit |
|---|---:|---:|---:|---:|
| Body RMS | 10 | 12 | 13 | 17 stage px |
| Worst body point | 20 guard L | 24 shoulder L | 26 ankle L | 34 stage px |
| Face RMS | 5 | 6 | 6 | 11 stage px |
| Joint effort | 2.8 | 2.8 | 2.8 | 3.4 |
| Chest/hips axis | 11° | 9° | 9° | 27° |
| Crossing depth | L in front | L in front | L in front | match the picture |

All three numerical fits passed the existing gate, including computed approved-head build range checks. The fit demonstrates the pose **can** be achieved with canonical fixed-length bones, not that every hidden or painted detail is anatomically correct. On A and B the navel is close to the surface axis (gold line), although it is not a rig landmark; the axis alone cannot certify surface anatomy. Both arms retain both blades. Independent blind review:
- A: no definite major failure, probable continuous limbs; reviewer initially inferred reversed leg laterality and flagged a possible near-foot handedness issue (0.57 confidence); canonical crossing fit supports the opposite (anatomical L forward). Hip roots and lower grip are occluded. Under the gate's fresh-eyes protocol A remains on hold for that ambiguity.
- B: no definite failure (overall confidence 0.85); reviewer independently read L near / R far (0.75), crossing (0.97), opposite big-toe placements (0.78); hip roots, lowered grasp and far toe count cannot be certified. B remains preferred if the owner chooses the v6-like pose, not approved.
- Every candidate still fails the raw alpha/matte guard. Pose fit is not delivery approval.

Full manually read inputs, solver metrics, and reprojected skeletons: [ultra-anatomy-fit.json](ultra-anatomy-fit.json).

## Optional Ultra C — anatomically straightforward frontal pose

![Neutral canonical mannequin front and side with guides](ultra-front-mannequin-guide.webp)

This is a directly posed/rendered neutral canonical mannequin, NOT a generated candidate. Both panels are the identical 3D pose. Bone lengths are unchanged; independent legs with mild asymmetric knee bends; frontal ribcage/pelvis with clear axis; elbows 15°/21°, knees 14°/30° (canonical hinge limits 4–150°/3–156°). Normalized effort 2.319 vs limit 3.4. Canonical gripped hands and katana sockets, blade planes point down/out and away from each leg; visually no crossover in either view. This is a neutral pose reference, not a formal image-gate pass for a not-yet-created C. The flat scalp crop is intentional because hair is omitted; anatomy, not the neutral material or face shader, is the reference. Source pose and 3D landmark coordinates: [ultra-front-pose-guide.json](ultra-front-pose-guide.json). The finished painting must repeat the anatomical solve plus independent fresh-eye inspection, alpha guard and owner visual selection. New pose would need new Ultra anchors/flow/relief/lids fitting; preserve animation behavior, separate glass and sword-on-line.

## Opus / artist handoff — candidate C (one authorized remaining generation, if chosen)

Read the original Lucy image production skill and authority files, then use the [front/side mannequin](ultra-front-mannequin-guide.webp) for **anatomy and pose only**. Use Ultra v6 and the canon character sheet for Lucy's identity, clothing, bare feet, correct face/eyes, prismatic flame hair, and both katana designs. Use unfiltered v5 Zero ONLY as rendering-quality/style reference, never as a body reference. Create one named GEN-V7-ULTRA-C, full-body portrait, transparent 1531×2160 target canvas (or nearest same-aspect native output without crop), not a modified A/B. Keep shoulders frontal, head facing forward, torso centerline and navel correctly joined to the same ribcage and pelvis, hips visibly coherent. Preserve Lucy's natural build and canonical nonchalant, assured expression and eye canon. Both feet are distinguishable, correctly handed, and anatomically connected; both hands have five correctly articulated digits firmly gripping the matching katanas. Follow the neutral front-view joint positions, mild stagger, and separated knees/feet; preserve full blades, orient them down and out with clear clearance from skin and clothing. Use the canonical mesh only as a physical pose guide; paint a high-quality stylized anime illustration in v5's unfiltered rendering, with lush prismatic hair and cloth reflections. Increase Ultra's aura: luminous golden smoke, filaments, warm vapor flowing in a controlled corona **behind and around** the silhouette, especially behind the shoulders and sweeping outward beneath; combine with restrained iridescent energy and fine gold motes. Do not cover the face, navel/waist, hands or blades with smoke. Avoid a flat opaque backdrop, thick feature-obscuring fog, added anatomy, wings/glass baked into the art, or redesigned costume. Maintain clean semitransparent edges and the alpha rules. Hair and aura need distinct readable silhouettes, and golden smoke should be kept separable where possible for matte and animation integration. No cropping at sword tips or feet. No extra calls, rerolls, or unapproved provider; confirm the route's actual model ID and record full prompt in C's receipt. After generating, map new art to this same rig, inspect foot handedness/grips/torso and both blades, compare to v6 on desktop/mobile with overlay/drift, self-review, and stop for Marco to select. Do not promote, merge, or deploy until owner approval.

No new generation expenditure in this anatomy-only work.
