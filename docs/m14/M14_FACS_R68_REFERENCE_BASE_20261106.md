# FACS head r68–r70 — r66 as the base: semantic anatomy, even side skin, symmetry and fairing (2026-11-06)

Worktree `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`, branch `integration/m14`, HEAD `36fbf53`.
Built incrementally on the existing uncommitted work (anatomy refactor, lip cleanup); nothing reset, committed,
pushed, merged or tagged. Goal and reference priority: `CLAUDE_FACS_REFERENCES_AND_GOAL_20261106.zip`
(`FINAL_GOAL_EN.md`). **This is a likeness step, not an accepted 1:1 result; Zhang's in-app review decides.**
No similarity percentage is claimed.

![Reference, before, after](facs-r68-reference-base-20261106/front-reference-before-after.png)

## 1. Base model chosen by evidence

Both candidates were rendered in the real Electron/Three runtime with the registered portrait camera (pupils on the
photo's pupils, 1312×1199) and at ±65° in textured and clay modes, same build and lights.

|                             | Installed round 2 (`23d13ca8…`)                       | r66 (`MH_Photo_Skin`, other session)                                         |
| --------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| Hair                        | painted cap under sparse Brush Cut cards; helmet look | dense strand crop with a natural hairline and flow                           |
| Brows                       | thin cards, read faint/orange                         | dark, straight, close to the photo                                           |
| Eyes, nose, mouth placement | round-2 fit                                           | further fitted (nose +5.5 mm, mouth raised/narrowed, volume fairing r63/r65) |
| Skin                        | synthesized MetaHuman texture, red-brown              | front projected from the photo; side seams                                   |
| Topology                    | canonical                                             | **identical head topology and UVs** (24,414 verts, checked)                  |

r66 was the more complete likeness, so it is the base. It could not be installed as-is: 116.6 MB (reader limit
64 MiB), and the runtime anatomy layer classifies regions with round-2 rest coordinates, which r66's refitted mouth
no longer matches (mouth region shifted 4.1 mm up on average) — that produced a grey smudge under the lip, a
lilac-grey upper lip and black cracks past the mouth corners.

## 2. Changes

**Asset (`scripts/facs/metahuman/prepare-refit-glb.py`, no geometry or morph change)** — r66 GLB → r68:

- `Head._FACS_SEMANTIC`: each vertex's canonical (round-2) rest position (topology/UV identity asserted).
  `GEO-Teeth._FACS_SEMANTIC`: actual position minus the head's refit displacement (8-NN interpolation).
- Dropped what nothing reads: morph-target NORMALs (the solver keeps position morphs only and recomputes normals per
  frame), head TEXCOORD_1..7. Strand hair NORMAL/TANGENT → int8, UV → uint16 (`KHR_mesh_quantization`; tangents are
  required by the anisotropic hair, without them it renders silver). Skin colour as 4096² JPEG.
- Result 64,841,840 bytes (under 67,108,864).

**Runtime (`apps/desktop/src/renderer/facs/`)**

- `facial-deformation.ts`: `semanticRest()`; every region decision (muscles, oral interior, lip ownership, lip band,
  jaw field, mandible core, neck, submental window, chin patch mask, upper-lip/incisor landmarks) reads it, while
  deformation uses the actual surface. The oral lining follows the measured mouth shift. The jaw anchor is the
  canonical chin anchor carried by its semantic vertex (keeps "chin never moves forward" on a refitted chin;
  exposed as `getDeformationDiagnostics().chinAnchor`). Inner-lip face removal now also requires tissue in front of
  the face (Möller–Trumbore toward +Z): at a refitted commissure some crossing faces are visible skin, and cutting
  them opened the corner cracks. Removed faces on r68: 94.
- `lip-surface.ts`: fold-repair weights are semantic; the commissure term is gated shallower (corner folds sit at
  12–15 mm depth). Visible lip-border foldovers on r68: 4 → 0, max move 2.66 mm.
- `portrait-materials.ts`: semantic masks; lip recolour eased (saturation ×0.90, brightness ×1.05, was ×0.60/×1.15,
  tuned for round 2's purple texture); lower vermilion ×0.78 (it faces the key light the photo did not have).
- `oral-cavity-shader.ts`: deep oral diffuse 0.075 → 0.2 (brief: 0.15–0.25; the cavity read as a black hole).
- `head-preview-controller.ts`: photo-like light energy with the same rig structure and fixed exposure: key 0.90 →
  1.6, fill 0.5 → 0.8 (`0xf2f5ff`), hemisphere 0.16 → 0.3, environment 0.25 → 0.45, cool rim unchanged.
- `facs-runtime-controller.ts/.test.ts`: diagnostics fallback includes the anchor; the two rigid-jaw expectations
  use the solver's anchor. `scripts/facs/metahuman/capture-candidate-review.mjs`: optional `FACS_AUDIT_EVAL`
  diagnostic hook.
- Install pins via `install-app-head.ps1` (`assetRevision` `metahuman-multiview-r68`).

Exact diff of this round only: [incremental.patch](facs-r68-reference-base-20261106/incremental.patch)
(SHA-256 `f2012baf…300c`, against the snapshot in `.tmp/m14/facs-r66-base-20261106/before/`; not a patch against HEAD).

## 2a. r69 — side skin and smile arc

Follow-up the same day, after the r68 review showed patches and seam lines on the side of the face:

- `scripts/facs/metahuman/blend-skin-sides.py` (new; texture only): the photo-projected front (forward-facing face
  inside the hairline/jaw oval) is kept unchanged. Its low-frequency colour is extended harmonically over the welded
  mesh (continuous across UV seams). Outside the front, sides/jaw/neck take that smooth colour times the texture's
  own sub-millimetre luminance detail, which removes r66's hard-edged projection patches; the ears only get a coarse
  colour ratio (their shading is real). Hair-painted scalp and oral/eye interiors are untouched.
- `facial-deformation.ts`: the generated oral-lining cup's rim moved from z=.020 to .012 (behind the incisors). At
  .020 it pushed through the thinner refitted lower-face skin when AU12 wraps the lips onto the dental arch (a
  black arc under the lower lip, also present on the plain r66) and in AU27 (what looked like teeth through the chin).
- Installed as `metahuman-multiview-r69`: GLB `df368066…8611`, 64,942,020 bytes; `correctives.json` `9421392d…02e8`.

![r68 and r69 sides](facs-r68-reference-base-20261106/r69-sides-before-after.png)

[r69 expressions against the photo](facs-r68-reference-base-20261106/r69-expressions.png),
[mouth states, front/65°, textured/clay](facs-r68-reference-base-20261106/r69-mouth-states.png). Captures:
`.tmp/m14/facs-diagnosis/visual-baseline/r69-final-neutral`, `r69-final-au26-50`, `r69-cup-au12/26/27`
(installed hash in every report, 0 browser errors). Desktop tests 2834/2834, contracts 74/74, both typechecks pass.

## 2b. r70 — symmetry, fairing, side detail, hair edge

Request: crooked mouth, left eye corner, angular nostrils from below, abrupt cheekbones, sharp chin/jaw edge,
plastic-smooth sides, scalp showing, cut-out sideburns. Installed as `metahuman-multiview-r70`.

- `scripts/facs/metahuman/beauty-refine-glb.py` (new; rest positions only, morphs relative and unchanged): mirror
  twins from the UV layout (exact) with a canonical-position tie-break. Mouth (lips, corners, inner mouth)
  symmetrized; the image-left eye's corners and lids take the mirrored image-right shape and its eye pivot is
  mirrored (it sat 0.94 mm deeper). Weighted Taubin fairing (no shrinkage) on the alar rims/nostril opening, the
  cheekbones and — with a wider radius — the mandible border and chin; eyes, lips, ears and the oral interior held
  fixed. Followers (teeth, lashes, eye shell, brows) take the skin displacement. An orientation guard halves moves
  wherever a triangle would turn over (thin lid layers): 0 reversed triangles.
- Mirror asymmetry with exact twins, r69 → r70: lip parting and corners median 3.64 → 0.00 mm (max 0.01 mm;
  |dY|, |dZ| ≤ 0.01 mm, < 1 % of the 56 mm mouth); inner canthus 1.72 → 0.00 mm median, outer canthus
  1.02 → 0.00 mm median (residual ≤ 0.65/0.82 mm |dY|/|dZ| where the guard backed off at the lid margin).
- `portrait-materials.ts`: pore detail normal sampled triplanar in object space (12.5 mm tiles, as the front had
  in UV), plus pore-scale roughness variation; same density on front, sides and neck, no view-angle falloff.
- `blend-skin-sides.py`: side detail taken at ~2 mm instead of 0.6 mm (pores/mottling visible again); in a scalp
  zone (above the hairline, temples, sideburns; not the ears or projected face) the painted hair edge is
  feathered with noise into strands and the scalp skin within ~4 mm of it is darkened toward the hair colour.
- GLB `7f504715…9038` (65,254,504 B), `correctives.json` `e9cd1890…42a4`, skin `face_basecolor_beauty.jpg`
  `c60b4a7c…7eeb`, all under `…/metahuman-multiview/20261106-r70/` (`MH_Beauty_Final.glb`, `beauty-report.json`).
- [r69 vs r70 below/35°/profiles/above](facs-r68-reference-base-20261106/r70-beauty-before-after.png),
  [r70 front states](facs-r68-reference-base-20261106/r70-front-states.png). Captures `r70-final`,
  `r70-final-au12`, `r70-final-au26` (installed hash, 0 browser errors). Desktop 2834/2834, contracts 74/74,
  typechecks pass.
- Limits: the fairing is deliberately conservative (max 1.3 mm) — nostril shape from below changes only slightly;
  the hair silhouette at the sideburns is the strand geometry itself, which this pass does not regrow; the
  forehead keeps the photo's orange-brown patches seen from above; the mouth is now symmetric although the
  reference photo's mouth sits ~1.2 mm right of centre.

## 2c. r71 — AU dynamics core (runtime only; the 0 % head and all materials unchanged)

The neutral head was accepted but AUs at 100 % looked broken: authored MetaHuman targets overshoot (AU9/AU10 up to
0.19 IPD, AU12/AU20 0.21–0.22), lifting AUs bulge outward, and composite expressions tore the mouth corners.
New module `apps/desktop/src/renderer/facs/au-dynamics.ts`, wired into `FacialSurfaceSolver`:

- **Tangent sliding (load time)**: lifting AUs (1, 2, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 20, 21) keep 25 % of
  their outward-normal component (AU6 40 %), measured against a _smoothed_ normal field so thin folds (lid margin,
  commissure) do not pull neighbouring vertices apart. Lip red, mouth interior and the lid aperture are exempt.
- **Eyelids**: lid skin over the globe (rest radius from the `FACS_EyePivot_*` centres) is projected back to its
  rest radius every frame — a spherical slide, never into or off the eye.
- **Amplitude limits at 100 % (IPD = 56.8 mm)**: AU1/2/4 ≤ 0.08, AU5/7 ≤ 0.04, AU9/10 ≤ 0.05, AU12/15/20 ≤ 0.12.
  Each AU's L/R/B targets and every corrective that names it share one scale. The corner dental-arc wrap (−Z around
  the teeth) now also applies to AU20.
- **Soft-tissue follow (load time)**: mouth AUs carry 15–35 % into the lower cheeks, alar base and chin; brow AUs
  20–50 % into the upper lids, glabella and forehead. Wide Gaussian falloff (σ 35 mm mouth / 25 mm brow, ~1.5× the
  moving area) from the AU's own moving region, blended out where the AU already moves; the whole modification is
  relaxed over the mesh. The chin rides the rigid mandible: its follow is re-added after the bone projection as a
  tangential slide carried by the jaw transform. Brows, lashes and the eye shell follow the skin under them.
- **Delta mush (per frame)**: after all AUs are summed, the dynamic displacement is relaxed twice over moved
  vertices and their 1-ring (Jacobi, ½ self weight). Never across the lip parting; lip red, the mouth interior and
  the mandible core are pinned. Normals are recomputed from the posed surface every frame (as before).

Measured on the installed r70 head in Electron (one launch, both cores, same camera;
[metrics](facs-r68-reference-base-20261106/r71-au-metrics.txt)):

| Case                      | Peak (IPD) before → after               | Flipped triangles before → after | Edges > 1.8× before → after  |
| ------------------------- | --------------------------------------- | -------------------------------- | ---------------------------- |
| AU1 / AU2 / AU4           | .139 / .135 / .144 → .094 / .079 / .082 | 0 / 0 / 14 → 1 / 1 / 0           | 116 / 146 / 58 → 36 / 4 / 0  |
| AU5 / AU7                 | .081 / .077 → .039 / .038               | 134 / 150 → 14 / 13              | 16 / 34 → 0 / 4              |
| AU9 / AU10                | .183 / .194 → .048 / .058               | 0 / 0 → 0 / 0                    | 34 / 118 → 0 / 8             |
| AU12 / AU15 / AU20        | .210 / .129 / .223 → .104 / .114 / .107 | 17 / 0 / 29 → 6 / 0 / 9          | 190 / 6 / 148 → 2 / 38 / 16  |
| AU6 / smile (6+12)        | .095 / .234 → .087 / .141               | 5 / 63 → 3 / 16                  | 0 / 230 → 0 / 2              |
| anger / disgust / sadness | —                                       | 394 / 66 / 12 → 62 / 0 / 0       | 300 / 438 / 68 → 4 / 18 / 38 |
| all 12 AUs at 100 %       | .389 → .328                             | 600 → 107                        | 3625 → 1975                  |

Follow (region mean / AU peak): AU15 chin .18, AU20 chin .26, alar base .27–.39, lower cheek .21–.54; AU2 upper lid
.54, glabella .36, forehead .23; AU4 .54 / .57 / .54. AU12's chin follow is only .05 (its lateral pull cancels at
the midline). Peaks slightly above a limit (AU1 .094, AU10 .058) come from the runtime's secondary coupling adding
other AUs, not from the AU's own target. AU26/27 and AU43 are unchanged (jaw and lid closure are authored rigidly;
their stretched-edge counts are the opening parting itself). Solver time per change is +3–8 ms (25–53 ms).

[Upper face](facs-r68-reference-base-20261106/r71-au-upper-before-after.jpg),
[mouth](facs-r68-reference-base-20261106/r71-au-mouth-before-after.jpg),
[combinations front](facs-r68-reference-base-20261106/r71-au-combos-before-after.jpg) and
[35°](facs-r68-reference-base-20261106/r71-au-combos-side-before-after.jpg) — top row before, bottom row after.
The "before" smile/fear/all-max black blobs under the lower lip and the disgust nose collapse are gone.

Exact diff of this round: [r71-au-dynamics.patch](facs-r68-reference-base-20261106/r71-au-dynamics.patch)
(SHA-256 `1deeeb6d…8474`, against the r70 state = the `before/` snapshot plus `incremental.patch`). One test
changed meaning: the rigid-core test now allows the chin's tangential skin slide (< 1.5 mm, < 0.5 mm forward)
instead of exact bone motion under mouth AUs; AU25 alone still leaves the chin exactly on the bone.

Still open: open-mouth interiors read dark with brownish lower teeth (fear, all-max); AU43 closure keeps its
authored lid folding; follow ratios are region means, tuned by measurement, not per-muscle anatomy.

## 2d. r72 — inversion guard, chin lift, spherical eye closure, post-coupling limit, enamel, symmetry

Runtime and materials only; the GLB and the 0 % head are unchanged. Same module and solver as r71, plus
`oral-cavity-shader.ts` / `portrait-materials.ts` and the symmetry default in `facial-response.ts`.

- **Soft pinning + inversion guard (#1).** The delta mush no longer hard-pins lip red and the mandible core: pin
  0.85 on the lips/core fading to 0 over 8 mm (lips) / 12 mm (core) of surface distance; only the seal (vertices on
  the lip contact line) stays at 1. After the mush, a guard flags any triangle whose normal turns against its rest
  normal (cos < 0.05) or whose edge falls below 25 % of rest length, and relaxes a feathered patch around it
  (displacement Jacobi toward the neighbourhood mean, patch widening while it keeps failing; needle slivers get their
  apex put back on the opposite edge). Every refined morph is untangled this way at 100 % at load; per frame the
  guard handles what combinations add (12 + 4 iterations). Patches always include both mirror sides.
- **Bilateral chin (#2).** The real cause of r71's .05: the authored AU12 already lifts the chin 3–4 mm, but the
  rigid mandible projection discarded it. Each mouth AU's own refined motion on the mandible core is now re-added
  as a tangential slide carried by the jaw. Bilateral follow is computed per side and superposed (lateral parts
  cancel on the midline, lift adds).
- **Eye closure (#3).** EyeClose L/R (AU43/45) is rebuilt at load: the whole upper lid sheet (skin, margin and
  conjunctival lining alike) rotates about the eyeball's horizontal axis, keeping each vertex's own radius. At each
  azimuth the angle lands the upper margin on the lower margin; it is held over the tarsal plate and fades out
  toward the brow, so the crease unfolds instead of the lining rolling outward. The guard leaves that sheet alone.
- **Post-coupling limit (#4).** Load-time scaling now targets 1.2 × the limit; per frame, after secondary
  coupling, each capped AU's summed motion is soft-saturated per vertex (identity to 60 % of the limit, then a tanh
  shoulder that never reaches it). Peak scaling also measures L+R together.
- **Teeth and cavity (#5).** Both arches get enamel wherever the base colour is white: albedo (0.86, 0.83, 0.78)
  keeping the texture's shading, roughness 0.15, clearcoat 0.8, occlusion floor 0.55 at the front easing to ~0.33 at
  the molars. Teeth/gum/tongue occlusion is by depth only (the forward lower arch and tongue tip are no longer
  forced to 70 %). Mucosa diffuse goes from ~0.75 at the aperture to 0.12 at the pharynx (was a flat ~0.2).
- **Symmetry and contours (#6).** Refined fields are mirror-exact over UV twins (B onto itself, L↔R). The jaw
  ownership masks, the cavity recession weight and the lip-parting cut are made mirror-exact too, and
  `symmetryLocked` now defaults to on (the 6 % micro-asymmetry stays available unlocked). In the cheek
  (zygoma → cheek apple) and jaw-line (angle → chin) zones, a vertex sinking along its normal more than 0.15 mm below
  its neighbours is lifted back, so no new dent or kink forms; the nasolabial crease and lips are outside the zones.

Measured on the installed head in Electron, same 23 cases and camera as r71
([metrics](facs-r68-reference-base-20261106/r72-au-metrics.txt); AU26/27/AU43/open-mouth r71 counts from the same
metric in Node on the r71 code):

| Case                                   | Flipped r71 → r72                       | Peak IPD r71 → r72 (limit)                                  |
| -------------------------------------- | --------------------------------------- | ----------------------------------------------------------- |
| AU1 / AU2 / AU4                        | 1 / 1 / 0 → 0 / 0 / 0                   | .094 / .079 / .082 → .071 / .076 / .075 (.08)               |
| AU5 / AU6 / AU7                        | 14 / 3 / 13 → 0 / 0 / 1                 | .039 / .087 / .038 → .036 / .090 / .038 (.04, AU6 uncapped) |
| AU9 / AU10                             | 0 / 0 → 0 / 0                           | .048 / .058 → .048 / .045 (.05)                             |
| AU12 / AU15 / AU20                     | 6 / 0 / 9 → 3 / 0 / 4                   | .104 / .114 / .107 → .115 / .107 / .105 (.12)               |
| smile / anger / disgust / sadness      | 16 / 62 / 0 / 0 → 8 / 0 / 0 / 0         | —                                                           |
| AU43 (= AU45)                          | 318 → 95                                | —                                                           |
| AU26 / AU27                            | 65 / 140 → 37 / 42                      | jaw, uncapped                                               |
| open-smile / surprise / fear / all-max | 131 / 69 / 65 / 107 → 47 / 39 / 39 / 46 | —                                                           |

- Chin follow under AU12: **.05 → .24** (AU15 .16, AU20 .41). Lower cheek .82, alar base .41.
- Symmetric input: mirrored displacement mismatch ≤ 0.1 mm on brows/lids, ≤ 0.9 mm at the mouth corners, where the
  base mesh itself is 2–3 mm off-mirror (was up to 9 mm with the jaw open).
- Contour dents ≤ 0.16 mm in every case (the guard's tolerance).
- Where the remaining flips are: the AU12/AU20/smile ones are micro-triangles inside the commissure; for the jaw
  cases 30 of 37 (AU26) face into the mouth (inner upper-lip fornix, hidden); AU43's sit where the closing sheet meets
  the static lateral canthus skin. The audit's flip count compares with neutral, so some are legitimate rotations
  of hidden mucosa.
- Not met: zero flips in every case, and a 90 % cut for AU12/AU20/smile/all-max/jaw.
- Cost: head load +3–4 s (load-time untangling, ~7 s in Node); solver 37–112 ms per change (r71 25–53).

[Upper face](facs-r68-reference-base-20261106/r72-au-upper-before-after.jpg),
[mouth](facs-r68-reference-base-20261106/r72-au-mouth-before-after.jpg),
[combinations](facs-r68-reference-base-20261106/r72-au-combos-before-after.jpg) and
[35°](facs-r68-reference-base-20261106/r72-au-combos-side-before-after.jpg) — top row r71, bottom r72;
[eye closure](facs-r68-reference-base-20261106/r72-eye-closure-r71-vs-r72.jpg) and
[open mouth](facs-r68-reference-base-20261106/r72-open-mouth-r71-vs-r72.jpg) enlarged (r71 above r72).
The closed eye shows skin and a lash line instead of the pink lining band; open mouths show a lit tongue and white
crowns on both arches instead of a black cavity with brown lower teeth.

Exact diff: [r72-au-dynamics.patch](facs-r68-reference-base-20261106/r72-au-dynamics.patch) (SHA-256
`c7454fa0…e4cf`, against the r71 state; verified to reproduce all nine files). Tests changed meaning:

- the rigid-core test allows the chin's tangential slide up to 3 mm, with < 1 mm along the posed normal;
- the default response is symmetric, and the 6 % asymmetry has its own unlocked test;
- teeth occlusion is depth-only, enamel covers both arches, and teeth clearcoat is 0.8.

Still open:

- a ~0.5 mm sliver of globe at the image-left lateral canthus when closed (the right side has none with
  mirror-exact lids, so likely the asset's eyeball placement);
- closed upper-lid skin shows texture stretch streaks;
- side molars read bright in AU27.

## 2e. r73 — eye corner and lid stretch, side teeth, visible-skin guard and frame time, commissure symmetry

Runtime and the teeth shader only; the GLB and the 0 % head are unchanged. Files: `au-dynamics.ts`,
`facial-deformation.ts`, `facs-runtime-controller.ts`, `oral-cavity-shader.ts` and their tests.

- **Eye corner (#1).** Measured first: the two eye pivots are exactly mirrored (±28.41 mm), so the eye centres
  are not the cause. The two globe meshes are not the same size: the image-left eyeball (`GEO-Eye-R`) is ~0.55 mm
  larger in every direction (front-hemisphere mean radius). While its lid closes, that globe is now drawn at its
  partner's size about its own centre (scale 0.957 at full closure, open eye untouched). The closure itself is now
  computed per eye in that eye's frame, with columns that the rotation leaves unchanged (the old column index
  drifted sideways with elevation), both margin curves smoothed across azimuth and the angle continuous in it.
  Tried and dropped: an extra 1.75° of closure at the lateral canthus (on the whole sheet, then on the margin rows
  only) and a 0.55 mm outward lift of the larger eye's lid. None closed the corner, and the extra closure added
  canthus flips.
- **Upper-lid stretch (#1).** The sheet now runs from just under the margin (soft edge) up to the sub-brow skin,
  including skin the authored target leaves still, with a quadratic ease. It fades out 8–14 mm above the eye
  centre so the brow stays put, and neither the per-frame delta mush nor the load-time relaxation shears it.
  AU43 area stretch by rest elevation (5° bands, mean/max), r72 → r73:
  0–5° 1.73/4.2 → 0.99/1.2, 10–15° 1.57/3.1 → 1.26/2.1, 20° 1.85/2.6 → 1.55/1.9, 25–30° 1.58/2.3 → 2.07/2.9.
  The peak is lower and has moved from the lash line to the crease.
- **Side teeth (#2).** The enamel light follows a buccal corridor: lateral distance from the midline
  (smoothstep 9→19 mm), plus depth behind the arch front. Incisors keep ≥ 0.60; canines back fall to 0.21, with
  specular and clearcoat cut by 70 %. In the AU27 render the side-tooth pixels brighter than 120/255 went 382 → 35
  (image-left) and 128 → 15 (image-right), peak 222 → 149; incisors unchanged (mean 107 → 104).
- **Guard and frame time (#3).** The guard no longer watches hidden lining: oral mucosa (`oralInterior > 0.5`)
  and lid conjunctiva (within 1.5 mm of its globe, facing it). It starts from the dirty region only (vertices that
  moved ≥ 10 µm). Per frame it runs 4 iterations (was 12 + 4) and rechecks only what the mirror averaging touched.
  The jaw's own folds, and those of a smile on an open jaw, are repaired once at load: AU26 and AU27 = 1, with
  and without AU12, at the full budget, through the controller's own weight resolution. They are replayed per
  frame, linear in the jaw angle and per side by AU12. Hot loops read raw arrays (no `getX`/`Math.hypot`, static
  masks precomputed, normals into a reused buffer), and the load-time follow kernel uses typed arrays.
- **Commissure symmetry (#4).** The procedural mouth terms read a mirror frame: rest and semantic coordinates
  averaged with each vertex's UV twin, so both commissures sit at the same place relative to their own rest
  position. These terms are the dental-arch wrap, corner contraction, jaw ownership, lip owner and rigid-core
  weight. Muscle masks, soft pins, contour zones and the bilateral chin slide are mirror-averaged too. The base
  mesh's 2.7 mm offset at the corners no longer reaches the motion.

Electron, same 24 cases and camera as r72
([metrics](facs-r68-reference-base-20261106/r73-au-metrics.txt); "visible" = triangles with fewer than two hidden
corners, the guard's own mask; per-change time is the median of 7 solves):

| Case                                   | Flipped r72 → r73 (visible r73)                       | Solve ms r73 (median) |
| -------------------------------------- | ----------------------------------------------------- | --------------------- |
| AU1 / AU2 / AU4 / AU5                  | 0 / 0 / 0 / 0 → 1 / 1 / 0 / 2 (0 / 0 / 0 / 1)         | 12 / 12 / 11 / 11     |
| AU6 / AU7 / AU9 / AU10                 | 0 / 1 / 0 / 0 → 4 / 1 / 0 / 0 (all 0)                 | 12 / 11 / 11 / 12     |
| AU12 / AU15 / AU20                     | 3 / 0 / 4 → 5 / 0 / 3 (all 0)                         | 13 / 14 / 11          |
| AU43 (= AU45)                          | 95 → 17 (5)                                           | 13                    |
| AU26 / AU27                            | 37 / 42 → 31 / 37 (2 / 0)                             | 12 / 12               |
| smile / anger / disgust / sadness      | 8 / 0 / 0 / 0 → 13 / 8 / 0 / 0 (1 / 0 / 0 / 0)        | 13 / 13 / 12 / 13     |
| open-smile / surprise / fear / all-max | 47 / 39 / 39 / 46 → 54 / 36 / 34 / 44 (5 / 3 / 0 / 1) | 20 / 15 / 17 / 19     |

- **Visible flips:** 0 in 16 of 24 cases. The rest (1–5) are sub-millimetre slivers: the inner commissure on the
  open jaw, the medial lower lid, and the lateral canthus skin when closed. The jaw cases' remaining totals are
  hidden mucosa that legitimately rotates.
- **Per-change time:** 10–20 ms median (r72: 37–112 ms). Single solves occasionally spike to 30–100 ms (garbage
  collection).
- **Head load:** 3.7 s in Node (r72: 6.9 s, r71: ~3.5 s), so the load-time work added since r71 shrinks from about
  3.4 s to about 0.2 s. That includes four jaw/smile bakes, 0.4 s.
- **Commissure left/right difference** under symmetric input (AU12, AU20, AU12+AU26): ≤ 0.04 mm (r72: 0.9 mm). Over
  the whole mouth region it is ≤ 0.01 mm for AU12/AU20. With the jaw open it is 0.25–0.32 mm low on the jaw side,
  where the rigid mandible must move the actual (asymmetric) bone.
- Chin follow, peaks and the lid sink are unchanged from r72 (AU12 chin .24; AU1 .071, AU10 .045, AU12 .115 IPD).

[Upper face](facs-r68-reference-base-20261106/r73-au-upper-before-after.jpg),
[mouth](facs-r68-reference-base-20261106/r73-au-mouth-before-after.jpg),
[combinations](facs-r68-reference-base-20261106/r73-au-combos-before-after.jpg) and
[35°](facs-r68-reference-base-20261106/r73-au-combos-side-before-after.jpg) are r72 on top, r73 below. Close-ups
(r72 above r73): [both closed eyes](facs-r68-reference-base-20261106/r73-eye-closure-r72-vs-r73.jpg),
[image-left lateral canthus](facs-r68-reference-base-20261106/r73-canthus-image-left-r72-vs-r73.jpg),
[image-left upper lid](facs-r68-reference-base-20261106/r73-upper-lid-image-left-r72-vs-r73.jpg),
[AU27 open mouth](facs-r68-reference-base-20261106/r73-open-mouth-r72-vs-r73.jpg).

Exact diff: [r73-au-dynamics.patch](facs-r68-reference-base-20261106/r73-au-dynamics.patch) (SHA-256
`ac1c8410…203c`, against the r72 state; verified to reproduce all seven files). New tests:

- the closed lid lands on the lower margin and the skin above the crease turns 35–55 % of the margin's angle;
- hidden lining is not watched;
- each globe's own size is measured, and the larger eyeball shrinks about its centre only while its lid closes;
- open-jaw and open-smile folds stay repaired: AU27 0, AU26 ≤ 2, AU12+AU26 ≤ 4 and AU12+AU27 ≤ 8 guard-level
  slivers at the inner commissure. The controller tests also yield a task before each head load, because
  back-to-back synchronous loads otherwise tripped vitest's worker RPC timeout;
- the two commissures move within 0.15 mm under symmetric AU12 / AU20 / AU12+AU26;
- the enamel shader carries the buccal corridor.

Still open:

- **Image-left lateral canthus:** a small wedge stays open when closed. With the globe at its partner's size it now
  shows pinkish lining instead of grey sclera. It is a pocket in the rest geometry at that corner and needs a
  corner zipper between the two margins, not more rotation.
- **Upper lid:** the stretch is lower and spread out, but faint vertical streaks remain just under the brow.
- **Side teeth:** they are darker, but still read as light grey shapes against the dark cavity.

## 2f. r74 — lateral-canthus zipper, lower-lid rise, stretch-aware lid texture

Runtime and skin shader only; the GLB and the 0 % head are unchanged. Files: `au-dynamics.ts`, `portrait-materials.ts`
and their tests. Every case except AU43/AU45 renders and measures as in r73 (same 24 cases and camera).

- **Lateral canthus (zipper).** Measured first with a z-buffered corner probe: the closed r73 corner exposed 2.2 mm²
  (image-left) and 1.3 mm² (image-right) of globe, and the lids stopped 0.6–2.0 mm apart over the outer columns. The
  cause was not the margin shape: the upper margin stays at ~0.21–0.25 rad elevation right up to the canthus, but a few
  carried vertices of the canthal pocket sit far lower (−0.19, −0.31 rad). They were taken for the margin of their
  bin, and the 7-bin smoothing spread that dip into the neighbouring columns, so the lid landed short. Now, over the
  outer 25 % of each fissure and one bin past it, the margin strip lands by a 4× finer, 5-column-median margin; the
  pocket between the lids collapses onto the seam in order (it does not get driven past the lower lid); the skin
  above the strip keeps the smooth coarse field. Closed: 0 mm² of globe at 0°, 35° and 65°, both eyes.
- **Lower-lid rise.** The lower lid rotates up 12 % of the aperture about its own globe (full at the margin, easing
  off 0.6 rad toward the cheek); the upper lid travels the other 88 %.
- **Lid texture streaks.** The brushed vertical streaks on the closed lid are texture, not shape: the skin a
  closing eye unfolds was hidden in the fold when the photo texture was projected. The skin shader now measures
  stretch per pixel (posed over rest surface area, from screen derivatives of the posed position and a new `facsRest`
  attribute) and reads the albedo that many mip levels softer (1.25·log₂ stretch, up to 3 levels; on the upper lid
  and sub-brow, mask `facsLid`, 3.25·log₂). Unstretched skin samples as before: against r73 the open eyes differ by a
  mean 0.02 / 765 (RGB sum per pixel, eye region; a few edge pixels up to 65) and the smile by 0.29 / 765 over the
  face. Deeper mips were tried and show the texture's block compression.
- **Tried and dropped:** an arc-length margin map, a chart-space azimuth blur of the angle field, a wider canthal
  hinge, and a local Jacobi relaxation of the lateral canthal skin. None removed the hood fold below without
  reopening the corner or adding camera-visible flips. Raising the brow fade to 12–22 mm brought the 25–45° bands to
  1.4–1.6× mean (≤ 2.0× max from 30° up), but dragged the lower brow hair onto the lid, so it was not kept.

AU43 (= AU45), Electron and Node, r73 → r74:

| Measure                                                                     | r73                                       | r74                                       |
| --------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| Exposed globe at the closed outer corners (probe, 0° / 35° / 65°)           | 2.2 + 1.3 mm² at 0°                       | 0 / 0 / 0 mm²                             |
| Flipped triangles, camera-visible (probe raster, both eyes, 0° / 35° / 65°) | —                                         | 0 / 0 / 0                                 |
| Flipped triangles, guard mask "visible" / total                             | 5 / 17                                    | 29 / 48                                   |
| Lid area stretch by rest elevation, mean/max: 20° · 25° · 30° · 35°         | 1.55/1.9 · 2.05/2.9 · 2.07/2.8 · 1.52/2.3 | 1.60/3.2 · 1.96/2.8 · 1.93/2.6 · 1.44/2.2 |
| Solve time per change, median                                               | 13.5 ms                                   | 13.3 ms                                   |

- The guard-mask count rose because the collapsed pocket's skin triangles at the outer canthus (x ≈ ±41–43 mm)
  fold under the closed lid; the mask counts them as skin. Rendering them shows none from any of the three angles.
- The 20° band's maximum (3.2×) is the margin strip at the zipped corner; the sub-brow bands improved only a
  little geometrically (2.8 → 2.6× at 30°). The visible streaks are handled in the shader instead.
- Every other case: flips, stretch, peaks and solve times as in r73 (10–20 ms median; the full table is in
  [metrics](facs-r68-reference-base-20261106/r74-au-metrics.txt)).

Close-ups (r73 above r74): [closed eyes](facs-r68-reference-base-20261106/r74-eye-closure-r73-vs-r74.jpg),
[image-left outer corner](facs-r68-reference-base-20261106/r74-canthus-image-left-r73-vs-r74.jpg),
[upper lids](facs-r68-reference-base-20261106/r74-upper-lid-r73-vs-r74.jpg),
[35°](facs-r68-reference-base-20261106/r74-closed-35deg-r73-vs-r74.jpg),
[65°](facs-r68-reference-base-20261106/r74-closed-65deg-r73-vs-r74.jpg),
[clay](facs-r68-reference-base-20261106/r74-closed-clay-r73-vs-r74.jpg),
[open eyes, unchanged](facs-r68-reference-base-20261106/r74-neutral-eyes-r73-vs-r74.jpg). Sheets (r73 on top):
[upper face](facs-r68-reference-base-20261106/r74-au-upper-before-after.jpg),
[mouth](facs-r68-reference-base-20261106/r74-au-mouth-before-after.jpg),
[combinations](facs-r68-reference-base-20261106/r74-au-combos-before-after.jpg),
[35°](facs-r68-reference-base-20261106/r74-au-combos-side-before-after.jpg); r74 alone at
[65°](facs-r68-reference-base-20261106/r74-au-eyes-side65.jpg) and in
[clay](facs-r68-reference-base-20261106/r74-au-eyes-clayFront.jpg).

Exact diff: [r74-au-dynamics.patch](facs-r68-reference-base-20261106/r74-au-dynamics.patch) (SHA-256
`940a1295…a756`, against the r73 state; verified to reproduce all four files). Tests: the closure test now expects
the lower lid's 12 % and the meeting point above it; new tests check that a pocket vertex in the lateral quarter
collapses between the lids while its neighbours land on the seam (fails with the zipper off), and that the skin
shader carries the stretch-biased albedo read, the rest surface and the lid mask.

Still open:

- **Lateral hood fold:** a faint line from the outer end of the closed upper lid toward the brow. It sits on a real
  fold of the rest mesh (the lateral end of the lid hood moves with the lid; the skin beside it does not).
- **Closed-lid texture:** the streaks are gone, but the closed lids read smoother than real lid skin (no fine
  horizontal lines).
- **Sub-brow stretch < 2.0×:** not met geometrically without moving the brow (see above).

## 2g. r75 — even lid unfolding, posed-space hood fairing, closed-lid skin relief, nose tip and side teeth

Runtime and shaders only; the GLB and the 0 % head are unchanged. Files: `au-dynamics.ts`, `facial-deformation.ts`,
`portrait-materials.ts`, `oral-cavity-shader.ts` and their tests.

- **Even lid unfolding, brow fence.** r74 eased the closing angle off quadratically with elevation, and the brow fade
  (8–14 mm above the eye centre) cut it, so the crease band took most of the stretch. Now each vertex gets its share of
  the way from the upper margin (0) to a brow fence 11 mm above the eye centre (1) by surface distance over the rest
  mesh. The angle runs out along that share with a constant slope and short eased ends. Two passes then re-weight the
  distances by the stretch the previous solve left (rows that took more than the mean count shorter), since a row's
  stretch per radian depends on whether its skin runs upward or forward under the brow. Above the fence nothing moves,
  including the authored morph's sideways slide. The upper sheet now reaches 16–26 mm from the eye centre (was 8–16 mm),
  so the ramp, not a radial fade, ends the motion. An elevation-based ramp was tried first and put 2.3× (mean) into the
  15–20° rows: the skin near the fence sits far from the eye centre.
- **Lateral hood fold, posed-space fairing.** After the closure, the closed positions themselves (not the displacement)
  are Taubin-smoothed for 12 iterations (λ 0.5, μ −0.53). The weight covers 2–20 mm lateral of the eye centre, from
  0 to 3 mm up. The margin seam, the canthal pocket and the brow are pinned through the unfolding share
  (weight 0 below 6 % and above 97 % of the way). It is part of the closure target, so the open head is untouched and
  the fairing scales with AU43/45.
- **Closed-lid skin relief (shader).** Only where the lid mask's skin is stretched (`smoothstep(1.15, 1.6, stretch)`,
  0 on the open head), the skin shader adds:
  - fine horizontal lid lines: 0.85 and 0.42 mm periods, wavering along the lid, each faded out below 3 px per period;
  - a soft residual supratarsal crease groove: 5.3 mm above the eye centre at its middle, lower toward the corners;
  - both applied as a screen-derivative bump on the posed surface, with roughness ±0.04.

  Coordinates come from a new eye-frame attribute `facsLidFrame`. The r74 stretch-biased albedo read stays. At the
  specified 0.03 normal tilt the lines did not show under the portrait's soft frontal light. The shipped slope is
  about twice that: 0.02 + 0.006 mm amplitude, groove 0.07 mm.

- **Lateral canthus rim (shader).** Closed, the lower lid's lateral rim showed as a lavender-pink lump. In clay it is
  an ordinary small bulge: its texels are the open eye's sclera and conjunctiva (near white), lit by the thin-tissue
  scatter. Under a rim mask (`facsCanthus`, 8–15 mm lateral, 0–4.5 mm below the eye centre), the shader now takes
  the albedo of the lid skin 3 mm below (texture step per mm of height from screen derivatives) at 85 %, and
  roughness 0.75. The amount follows a new per-side closure uniform (max of AU43/45/46). A desaturate-and-darken
  version was tried first and read as a shaded eyeball (grey-blue).
- **Nose tip in the smile (geometry, all AUs).** In AU12 and every smile the nose tip moved as a block against the
  alae, a ring of spiky triangles that rendered as two dark specks above the nostrils. The cause was the welded graph:
  it cuts every edge whose ends move opposite ways in the authored lip parting (AU25), and AU25 moves the tip and the
  alae opposite ways by microns, so the graph was cut around the tip. The follow relaxation and the per-frame mush then
  sheared it off. The cut is now limited to the mouth (semantic y −88 to −48 mm, |x| < 34 mm). This also took out
  other stretch and crush the cut had caused (table below).
- **Side teeth (shader).** In the open mouths the buccal-corridor teeth were neutral grey, like stone. Their light
  now falls to 0.17 (was 0.21), with 85 % less specular and clearcoat (was 70 %), warmed to shadowed ivory (×1.0,
  0.88, 0.78).

AU43 (= AU45), Node probe (both eyes alike), r74 → r75:

| Measure                                                                       | r74                                                       | r75                                                       |
| ----------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------- |
| Lid area stretch by rest elevation, mean/max: 15° · 20° · 25° · 30° · 35°     | 1.20/2.05 · 1.60/3.17 · 1.96/2.82 · 1.93/2.59 · 1.44/2.15 | 1.37/2.17 · 1.56/1.88 · 1.72/2.09 · 1.71/2.10 · 1.37/2.01 |
| Triangles over 2× in those bands                                              | 36                                                        | 15                                                        |
| Skin motion 14 · 16 · 18 · 20 mm above the eye centre, max (brow)             | 0.54 · 0.39 · 0.34 · 0.33 mm                              | 0.36 · 0.30 · 0.27 · 0.25 mm                              |
| Skin motion at 12 mm (lower brow fringe), mean/max                            | 0.85/1.58 mm                                              | 0.50/0.97 mm                                              |
| Lateral hood, dihedral angle across edges p95 / p99 (open eye: 28.5° / 53.5°) | 62.8° / 163.1°                                            | 34.1° / 64.2°                                             |
| Exposed globe, camera-visible flipped triangles (0° / 35° / 65°)              | 0 / 0 / 0, 0 / 0 / 0                                      | 0 / 0 / 0, 0 / 0 / 0                                      |

- The 10° band's single maximum (2.9×, r74 3.2× in the 20° band) is the zipped margin strip at the lateral corner.
- **Stretch goal not met:** the peak target (< 1.85×) is not reached. Every band's mean is ≤ 1.72×, but 15
  triangles per eye stay between 2.0 and 2.2×. Most sit in the last lid row under the fence (the mesh has ~2 mm rows
  there). The brow-fringe row above it (~13 mm) has to stay still. Raising the fence to 12 mm changed nothing (same
  rows); 3–4 re-weighting passes oscillated (up to 3.0×).

Electron, 24 cases, r74 → r75 (cases not listed are as in r74; full table in
[metrics](facs-r68-reference-base-20261106/r75-au-metrics.txt)):

| Case                        | max stretch r74 → r75 | triangles > 1.8×                        | crushed < 0.45            | min stretch | flips (mask vis/total)   |
| --------------------------- | --------------------- | --------------------------------------- | ------------------------- | ----------- | ------------------------ |
| AU43, AU45                  | 4.09 → 3.92           | 246 → 192                               | 50 → 48                   | 0.27 → 0.30 | 29/48 → 29/50            |
| AU12                        | 3.02 → 1.44           | 28 → 0                                  | 0 → 0                     | 0.46 → 0.61 | 0/5 → 0/5                |
| smile                       | 3.02 → 1.80           | 28 → 0                                  | 24 → 24                   | 0.39 → 0.39 | 1/13 → 1/13              |
| AU15 / sadness              | 4.00 → 4.00           | 90 → 68 / 94 → 68                       | 4 → 0                     | 0.27 → 0.58 | as r74                   |
| AU20                        | 6.26 → 6.26           | 26 → 4                                  | 0                         | 0.57        | as r74                   |
| AU26 / surprise             | 56.3 (mouth interior) | 2147 → 2143 / 2255 → 2251               | 10 → 0                    | 0.35 → 0.53 | 2/31 → 2/29, 3/36 → 3/34 |
| anger · disgust             | as r74                | 10 → 2 · 66 → 40                        | as r74                    | as r74      | as r74                   |
| fear · all-max · open-smile | as r74                | 2213 → 2193 · 2169 → 2115 · 1761 → 1733 | 8 → 2 · 38 → 34 · 56 → 46 |             | 0/32 · 1/44 · 5/54       |

Solve time per change, median: 10.8–21.3 ms (r74 9.2–19.8 ms).

Close-ups (r74 above r75):

- [closed eyes](facs-r68-reference-base-20261106/r75-eye-closure-r74-vs-r75.jpg)
- [upper lids](facs-r68-reference-base-20261106/r75-upper-lid-r74-vs-r75.jpg)
- [lid skin, 4×](facs-r68-reference-base-20261106/r75-lid-skin-4x-r74-vs-r75.jpg)
- [image-right outer corner](facs-r68-reference-base-20261106/r75-canthus-image-right-r74-vs-r75.jpg)
- [clay](facs-r68-reference-base-20261106/r75-closed-clay-r74-vs-r75.jpg)
- [35°](facs-r68-reference-base-20261106/r75-closed-35deg-r74-vs-r75.jpg)
- [65°](facs-r68-reference-base-20261106/r75-closed-65deg-r74-vs-r75.jpg)
- [smile, nose tip](facs-r68-reference-base-20261106/r75-smile-nose-r74-vs-r75.jpg)
- [open smile, side teeth](facs-r68-reference-base-20261106/r75-open-smile-teeth-r74-vs-r75.jpg)
- [open eyes, unchanged](facs-r68-reference-base-20261106/r75-neutral-eyes-r74-vs-r75.jpg)

Sheets (r74 on top):

- [upper face](facs-r68-reference-base-20261106/r75-au-upper-before-after.jpg)
- [mouth](facs-r68-reference-base-20261106/r75-au-mouth-before-after.jpg)
- [combinations](facs-r68-reference-base-20261106/r75-au-combos-before-after.jpg)
- [35°](facs-r68-reference-base-20261106/r75-au-combos-side-before-after.jpg)
- [65°](facs-r68-reference-base-20261106/r75-au-eyes-side65-before-after.jpg)
- [clay](facs-r68-reference-base-20261106/r75-au-eyes-clay-before-after.jpg)

Exact diff: [r75-au-dynamics.patch](facs-r68-reference-base-20261106/r75-au-dynamics.patch) (SHA-256
`71db39cd…88ed`, against the r74 state, LF line endings as the repository stores them; verified to reproduce
all seven files).

Tests:

- The closure test now expects an even step per row up to the brow and no motion at or above 11 mm. It fails on r74,
  where the brow moved.
- A new test carves a 1.5 mm groove across a lateral-hood patch: closed, the groove is under half its depth, the
  margin still lands, and the medial lid keeps its sphere. It fails with the fairing off.
- A new real-head test bounds the nose-tip edge stretch in AU12 at 1.6: 1.23 now, 3.0 with the old cut.
- The material tests check the lid frame and rim attributes, the relief, the rim tint, the closure uniform and the
  side-teeth terms.

Still open:

- **Lid stretch peak:** 15 triangles per eye at 2.0–2.2× (see above).
- **Smile shape:** the mouth corners lift little and the nasolabial fold stays shallow; this is the authored AU12
  under the anatomical cap (0.12 IPD), not changed here.
- **Image-left outer corner:** a small dark corner shadow when closed, as in r74.

## 2h. r76 — neutral-head repairs (hairline, scalp, side hair, nostrils, chin) and fuller expressions

Runtime and shaders only; the GLB is unchanged. The neutral head now changes where it had visible defects: hairline,
scalp, temples and sideburns, nostrils, lateral chin. Files: `portrait-materials.ts`, `facial-deformation.ts`,
`au-dynamics.ts` and their tests, plus `facs-runtime-controller.test.ts`. The audit gained close-up views: lower face at
0° and 35° (also clay), nostrils from below at 0° and 30°, profile, crown, and forehead hairline at 0° and 35°.

**Neutral head**

- **Forehead smudge (hairline).** Not a scalp tint in the shader, and not the albedo at the forehead vertices (flat,
  luma ≈ 130 up to the roots). Rendering without the strands showed the cause: the photo's painted scalp reaches a few
  millimetres below the strand roots. On the right it shows as a grey-lilac band, on the left as pale flecks.
  - At load, each head vertex gets a hair coverage value from the strand roots and first segments (`facsScalp.x`,
    Gaussian 2 mm), plus a hairline zone around the hair (`facsScalp.y`, 4 mm).
  - In the zone, paint the strands don't cover and that differs from the skin 12 mm below (darker or lighter) is
    replaced by that skin.
  - Under real hair the scalp is the skin darkened toward a warm charcoal.
  - The hairline therefore follows the actual hair.
- **Side hair and sideburns.**
  - With the scalp under-colour above, the flat painted patch at the temples is gone and the sideburn edge follows
    the strands.
  - Strands at the temples, sides and sideburns (|x| from 45 mm, below the parietal ridge, front half) are drawn about
    twice as thick: their tube radius grows 0.06 mm along the strand normals in the hair shader.
- **Nostrils.**
  - The bright ledge was the lit vestibule wall inside the opening. Ray-traced occlusion of the nose region found the
    vertices more than 60 % hidden: 352, at |x| 2–11 mm, y −46…−38 mm, z 20–31 mm.
  - An ellipsoid fitted to them (3 standard deviations), combined with a facing test toward its axis, gives the mask
    `nostrilInterior`. Inner vertices average 0.76; 2 of 2,024 outer vertices exceed 0.3.
  - The skin shader takes masked faces to 6 % light with no specular.
  - The alar rims and columella are faired at load (Taubin; mean 0.07 mm, at most 0.44 mm).
- **Lateral chin corners.** `neutralFaceFairing` smooths the actual neutral surface at load and adds the result to the
  neutral correction, so every expression starts from it:
  - Taubin across the lateral chin and lower jaw border (|x| 10–50 mm, below the lower lip);
  - plain Laplacian at the two corners (|x| 15–45 mm), which also pulls the convex bulges in;
  - open boundaries stay put;
  - result: 680 vertices, mean 0.68 mm, at most 4.2 mm at the corners. The front silhouette now curves from the
    chin to the jaw.
- **WebGL limit.** The skin's new per-vertex inputs passed WebGL's 16 vertex attributes (the shader failed to link).
  The lid, canthus, nostril and fold masks now share one `vec4` (`facsMasks`).

**Expressions**

- **AU12 / smile.** In r75 the cheek above the fold lifted as much as the mouth corner (4.98 vs 4.27 mm), so no
  fold formed.
  - The corner is now pulled further along a zygomatic arc (commissure Gaussian, 9 mm) and wraps back around the
    teeth.
  - Along a nasolabial curve from the alar base to 8 mm outside the corner, a 0.7 mm sulcus is pinched in and a
    1.4 mm malar roll raised.
  - The sulcus has a 0.65 soft pin against the per-frame smoothing, and the skin shader shades it with AU12 (up to
    25 % direct, 35 % ambient light).
  - The AU12 amplitude cap rises from 0.12 to 0.16 IPD.
- **AU4.** The medial brows are also drawn 1.6 mm toward the midline (from 8 mm above the eye centres, clear of the
  lids; a first version reached the lids and flipped 4 lid triangles in anger).
- **AU17, AU18.**
  - The mouth's soft-tissue spread into the cheeks lifted the alar base 3.9 mm in AU17 and pushed it 2.4 mm forward
    in AU18. Both AUs no longer spread into the cheeks; their chin motion is still re-added over the jaw.
  - AU17 had no amplitude cap (peak 11 mm, worst stretch 7.2×); now 0.10 IPD.
- **Checked, unchanged:**
  - AU1 (medial brow +4.0 mm), AU2 (lateral +4.2 mm);
  - AU1+AU4 (medial up, lateral down: the oblique worried brow);
  - AU6 (lower lid +2.4 mm and 1.2 mm forward);
  - AU7, AU9, AU10, AU15 (corner −5.0 mm).

Landmarks, Node probe, mm (x lateral +, y up, z forward), r75 → r76:

| Case     | Landmark                     | r75                             | r76                             |
| -------- | ---------------------------- | ------------------------------- | ------------------------------- |
| AU12     | mouth corner                 | (2.4, 3.5, −0.4), 4.3 mm at 55° | (4.8, 4.9, −1.6), 7.1 mm at 46° |
| AU12     | cheek above the fold         | 5.0 mm                          | 5.1 mm                          |
| AU6+AU12 | mouth corner                 | 4.7 mm at 56°                   | 7.5 mm at 47°                   |
| AU4      | medial brow                  | (−1.0, −2.8, 0.1)               | (−1.9, −2.8, 0.1)               |
| AU17     | chin / lower lip / alar base | 8.8 / 10.2 / 3.9 mm             | 5.3 / 5.3 / 0.3 mm              |
| AU18     | alar base                    | 2.4 mm forward                  | 0.1 mm                          |

**Not done (item 6, lid fence cushion).** A C1 cushion that keeps 4, 12 or 20 % of the closing angle from 0.5 mm
under the fence to 2.8 mm over it left 17, 16 and 17 triangles over 2× (r75: 15). At 20 % the 30° band reached 3.1×
and a trace of eyeball showed at 65°, so it was reverted. The 2.0–2.2× triangles are spread over the rows from 9 to
12 mm (a ~1.7× mean with ±20 % per triangle), not concentrated in the fence row; lowering them needs more lid geometry
under the brow (a mesh change).

Electron, 27 cases (AU17, AU18 and AU1+AU4 added), r75 → r76; every case not listed measures as in r75 (full table
in [metrics](facs-r68-reference-base-20261106/r76-au-metrics.txt)):

| Case                | peak (IPD)    | max stretch           | edges > 1.8× | crushed < 0.45 | flips (mask vis/total) |
| ------------------- | ------------- | --------------------- | ------------ | -------------- | ---------------------- |
| AU12                | 0.115 → 0.146 | 1.44 → 1.52           | 0 → 0        | 0 → 32         | 0/5 → 0/5              |
| smile               | 0.158 → 0.158 | 1.80 → 1.80           | 0 → 0        | 24 → 59        | 1/13 → 1/11            |
| open-smile          | 0.307 → 0.306 | 69.4 (mouth interior) | 1733 → 1767  | 46 → 122       | 5/54 → 3/59            |
| AU17                | 0.196 → 0.106 | 7.24 → 4.07           | 10 → 6       | 4 → 0          | 0/25 → 0/16            |
| AU4, AU1+AU4, anger | as r75        | as r75                | as r75       | as r75         | as r75                 |

- **Crushed edges in the smiles:** the new compressions are the sulcus pinch and the wrapped corner. The remaining
  smile flip (16.9, −5, 10.1) was there in r75.
- **Open jaw:** AU12+AU27 leaves 11 inverted triangles after the per-frame guard (r75: within 8), all inside the open
  commissure; none face the camera at 0° or 35°.
- **Neutral pixels, r75 → r76:** the hairline, temples, nostrils and chin change (hairline band mean 37 / 765, RGB sum); open eyes 0.11 and
  mouth 0.04 / 765.
- **Solve time per change, median:** 10.8–20.5 ms.

Close-ups (r75 left, r76 right):

- [forehead hairline, 0° and 35°](facs-r68-reference-base-20261106/r76-hairline-r75-vs-r76.png)
- [profile and crown](facs-r68-reference-base-20261106/r76-side-hair-r75-vs-r76.png)
- [nostrils from below, 0° and 30°](facs-r68-reference-base-20261106/r76-nostrils-r75-vs-r76.png)
- [chin, 0°, 35° and clay](facs-r68-reference-base-20261106/r76-chin-r75-vs-r76.png)
- [AU12 and smile](facs-r68-reference-base-20261106/r76-smile-r75-vs-r76.png)

Sheets (r75 on top):

- [upper face](facs-r68-reference-base-20261106/r76-au-upper-before-after.jpg)
- [mouth](facs-r68-reference-base-20261106/r76-au-mouth-before-after.jpg)
- [AU17, AU18, worried, AU4, AU12, smile](facs-r68-reference-base-20261106/r76-au-new-before-after.jpg)
- [combinations](facs-r68-reference-base-20261106/r76-au-combos-before-after.jpg)
- [35°](facs-r68-reference-base-20261106/r76-au-combos-side-before-after.jpg)
- [65°](facs-r68-reference-base-20261106/r76-au-combos-65-before-after.jpg)
- [clay](facs-r68-reference-base-20261106/r76-au-clay-before-after.jpg)

Exact diff: [r76-au-dynamics.patch](facs-r68-reference-base-20261106/r76-au-dynamics.patch) (SHA-256 `e1f9c7e4…87b4`,
against the r75 state; verified to reproduce all six changed files).

Tests:

- **Real head:**
  - AU12 corner lift 4.5–6 mm on a 42–48° arc, moving more than the cheek;
  - AU4 medial brows down and together;
  - AU17 chin up with the alar base still, and AU18 likewise.
- **Fairing:** a bumped chin patch comes down more than 0.5 mm, open edges stay, and a patch outside the regions
  doesn't move.
- **Materials:**
  - the nostril mask (a wall facing the axis yes, the outer rim no);
  - hair coverage from a strand;
  - the side-strand shader;
  - the scalp, nostril and fold terms;
  - the packed `facsMasks`.
- **Guard allowance:** AU12+AU27 is now allowed 11.

Still open:

- **Lid stretch peak:** see item 6 above.
- **Temple strands:** thicker strands make the groom's tuft pattern a little more visible at the temple.
- **Side teeth:** a little grey at the far ends of the open mouth.
- **Image-right inner eye corner:** a small bright highlight seen from below, in r75 too.

## 2i. r77 — finer temple hair, less folded smile and lids, warm far molars, caruncle patch, expression creases

Runtime and shaders only; the GLB is unchanged. Files: `portrait-materials.ts`, `oral-cavity-shader.ts`,
`au-dynamics.ts`, `facial-deformation.ts` and their tests, plus `facs-runtime-controller.test.ts`.

- **Temple hair (r76 side effect).**
  - Instead of a uniform 2×, side strands now widen about 1.1× at the root, 1.8× mid-shaft, easing toward the tip
    (uv.x runs root to tip).
  - A screen-space dither thins them over the first ~2 mm out of the skin.
  - Each widened tube is cut around its circumference into 3–4 stripes (gaps discarded, each stripe its own shade,
    ±15 %), so a thick strand reads as several fine hairs. The groom's own fan pattern is still faintly visible.
- **Compressed smile edges (r76: AU12 32, smile 59, open smile 122).** Located with a probe (edges under 0.45 of
  their rest length):
  - **AU12:** all 32 were hidden oral lining inside the mouth corners. The corner pull now relaxes that lining's
    motion toward its neighbours (8 Jacobi rounds, within 14 mm of the corner): 16. A general relaxation of every
    short edge, and a stronger lining relaxation (20 rounds over 16 mm), did worse (27 and 23) and cost corner lift;
    neither is kept.
  - **AU6 (12, all visible at the eye corners):** not in the AU6 target (0 there) but from the per-frame lid sphere,
    which pulled the lower lid the cheek raiser bunches forward back onto the eyeball sphere. Sunken lid skin is
    still pushed out in full; raised skin is now pulled back by 35 % (`LID_PULL_IN`). AU4, AU5, AU6 and AU7: 0. A
    one-way projection (0 %) left 4 short edges in AU4 (at 0.43).
  - **Inner lower lid and lateral orbital rim:** AU12's own motion fades out over these two spots (4–5 mm), which
    AU6 moves; their sum had folded the canthal skin.
  - **Result:** smile 59 → 28 (−53 %, short of your < 25); the remaining 14 + 14 are hidden lining and the sum at the
    eye corners. The corner keeps its lift (4.9 mm at 46°).
- **Side and far teeth.** Enamel from 14–20 mm lateral and behind the arch front keeps its light level but takes the
  oral cavity's warm amber (0.28, 0.16, 0.13), with specular and clearcoat at 0 there. A first mask from 20 mm
  lateral, deep only, barely reached the visible side teeth.
- **Inner eye corner highlight (seen from below).** It was not a specular problem in the corner:
  - the caruncle ("tear") material region is a plain ellipsoid, and 17 of its 21 vertices are forward-facing skin
    beside the inner corner;
  - that skin rendered with the glossy wet material: a brown star-shaped patch (image-left) and the hot white sliver
    (image-right) seen from below;
  - the caruncle material now applies only to tissue turned toward the eye (normal z < 0.5).
- **Expression creases (skin shader, active with their AU; a bump on the posed surface plus a little shade).** A
  second activity uniform carries AU4, AU9 and AU15 left/right. In the order they appear in the shader:
  - **AU4:** two soft vertical glabellar furrows, 4.5 mm off the midline, 8–21 mm up, leaning in toward the top;
  - **AU9:** two or three uneven creases across the radix, and a deeper alar-facial groove round each ala;
  - **AU6 (per side):** the orbicularis roll 8 mm below the eye centre, with a soft shadow under it;
  - **AU15 (per side):** a marionette shadow from the mouth corner toward the lateral chin.

  First versions of the AU4 furrows (0.9 mm wide) and the AU9 creases (five regular stripes) read as drawn lines and
  were softened.

Electron, 27 cases, r76 → r77 (every case not listed measures as in r76; full table in
[metrics](facs-r68-reference-base-20261106/r77-au-metrics.txt)):

| Case       | crushed < 0.45 | flips (mask vis/total) | min / max stretch  | edges > 1.8×                 |
| ---------- | -------------- | ---------------------- | ------------------ | ---------------------------- |
| AU6        | 12 → 0         | 0/4 → 0/2              | 0.38 → 0.47 / 1.64 | 0                            |
| AU12       | 32 → 16        | 0/5 → 0/11             | 0.36 → 0.26 / 1.52 | 0                            |
| smile      | 59 → 28        | 1/11 → 2/16            | 0.34 → 0.23 / 1.78 | 0                            |
| open-smile | 122 → 36       | 3/59 → 4/59            | 0.38 → 0.31        | 1767 → 1779 (mouth interior) |
| anger      | 32 → 12        | 0/8                    | 0.28 → 0.29        | 2                            |
| AU43, AU45 | 48 → 56        | 29/50 → 33/53          | 0.30 → 0.23 / 3.92 | 192                          |
| AU1, AU2   | 0              | as r76                 | as r76             | 20 → 24                      |

- **Closed eye:** the extra guard-mask flips sit at the canthi, under the closed lid. The probe raster finds 0
  camera-visible flipped triangles and 0 exposed globe at 0°, 35° and 65°, as in r76; lid stretch and hood sharpness
  are unchanged.
- **Smiles:** the added smile flip sits beside r75's at the inner lower lid (16.8, −4.6); the probe finds no
  camera-visible flip there at 0° or 35°.
- **Solve time per change, median:** 10.8–20.0 ms.

Close-ups (r76 first, r77 second):

- [temple hair, profile and 35°](facs-r68-reference-base-20261106/r77-temple-hair-r76-vs-r77.png)
- [smile, lit and clay](facs-r68-reference-base-20261106/r77-smile-r76-vs-r77.png)
- [side teeth, open smile and fear](facs-r68-reference-base-20261106/r77-molars-r76-vs-r77.jpg)
- [inner eye corners from below](facs-r68-reference-base-20261106/r77-inner-corner-r76-vs-r77.png)
- [AU4 and worried glabella](facs-r68-reference-base-20261106/r77-glabella-r76-vs-r77.jpg)
- [AU9 nose](facs-r68-reference-base-20261106/r77-nose-wrinkle-r76-vs-r77.jpg)
- [smile and AU6 lower lids](facs-r68-reference-base-20261106/r77-lower-lid-roll-r76-vs-r77.jpg)
- [AU15 marionette](facs-r68-reference-base-20261106/r77-marionette-r76-vs-r77.jpg)

Sheets (r76 on top):

- [upper face](facs-r68-reference-base-20261106/r77-au-upper-before-after.jpg)
- [mouth](facs-r68-reference-base-20261106/r77-au-mouth-before-after.jpg)
- [expressions](facs-r68-reference-base-20261106/r77-au-expr-before-after.jpg)
- [combinations](facs-r68-reference-base-20261106/r77-au-combos-before-after.jpg)
- [35°](facs-r68-reference-base-20261106/r77-au-combos-side-before-after.jpg)

Exact diff: [r77-au-dynamics.patch](facs-r68-reference-base-20261106/r77-au-dynamics.patch) (SHA-256 `524c0a2b…5244`,
against the r76 state; verified to reproduce all six changed files).

Tests:

- **Real head:** AU6 and AU4 leave no visible-skin edge under 0.45 of its rest length; AU12 none on the skin and
  fewer than 20 in the hidden lining; the smile fewer than 16 on the skin.
- **Materials:** forward-facing skin inside the caruncle region keeps the skin material; the hair taper and breakup,
  the side-teeth amber, the expression relief and the second activity uniform are checked.

Still open:

- **Smile compression:** 28 edges, not under 25.
- **Temple groom:** its fan pattern is still faintly visible.
- **Expression creases:** subtle by design. The AU9 bridge crease can still read as a fine line close up.
- **Lid stretch peak:** 15 triangles per eye at 2.0–2.2× (r75/r76).

## 2j. r78 — the 11-AU stress pose, nasal framework, antagonists, chin carving, collapsible AU card

Runtime and UI; the GLB is unchanged. Files: `au-dynamics.ts`, `facial-deformation.ts`,
`facs-runtime-controller.test.ts`, `authoring/AuthoringPreview.tsx` (+ test), `authoring/authoring.css`. The audit
gains the stress pose (AU1 0.5; AU2, AU4, AU6, AU12, AU13, AU18, AU20, AU21, AU22, AU23 at 1) with all close-ups.

- **Stress pose diagnosis (r77).** In the stress pose the nose was crushed flat and widened, and the upper lip was
  hauled into a shelf over the gums.
  - Probing each AU: AU12, AU13, AU20, AU22 and AU23 each moved the nose tip, columella and alae by 1–3 mm, and they
    added up. In a 7-AU subset the tip moved 3.6 mm (pushed back), the columella 7.0 mm and the ala 7.7 mm.
  - The mouth's soft-tissue spread reached up to 30 mm below the eye line, over the nose. AU22 alone lifted the
    upper-lip centre 5.2 mm.
- **Nasal framework.**
  - At load (`holdNose`), mouth and cheek AUs (the mouth spread set and AU6) lose their motion on the dorsum, tip and
    columella. The alar wings keep 40 % (AU10, AU12) or 15 % (the others). AU9 is untouched.
  - Per frame, after the AUs are summed, a soft budget caps the nasal core at 1.2 mm and the alae at 1.8 mm, however
    many AUs stack.
- **Antagonists.** With the lip sphincter (AU18, AU22, AU23) and the radial corner pull (AU12, AU13, AU20) both on,
  each group's weights are damped by half the weaker group's strength. Both at full, they average instead of adding.
- **Chin corners.**
  - **Rest.** The neutral fairing now first carves the lateral chin corner in along its normal, up to 4.5 mm (Gaussian
    8 × 7 mm at |x| 29 mm, 99 mm below the eye line). That is the diagonal ridge the sharpest neutral folds trace from
    (35, −95) to (20, −105) mm; a first carve 7 mm lower missed it. The corner Laplacian zone is extended up to
    −86 mm. The chin correction is now a mean 1.6 mm, at most 5.9 mm (r77: 0.68 / 4.2).
  - **Per frame.** The lateral chin border (|x| 14–40 mm) is faired in posed space (`fairMoving`, 4 Taubin rounds),
    weighted by how far each vertex has moved, so the neutral face is untouched.
  - **Open boundaries.** These stay out of the carve as they do out of the fairing.
- **AU card.** "AU 数值 · 驱动模型" has a 收起 ▾ button. Collapsed, it is a 28 px pill at the bottom right,
  "AU 驱动（N 激活）展开 ▴" (163 px wide with 11 AUs); a click expands it again. The state is remembered per viewer
  in local storage. Captured in an isolated app profile with the stress pose entered through the UI.

Stress pose, Node probe (mm moved), r77 → r78: nose tip 3.6 → 0.2 (7-AU subset in r77), columella 7.0 → 0.1, ala
7.7 → 1.0, upper-lip centre 5.7 → 2.8. Single AUs keep their lip motion (AU12 corner 4.9 mm at 46°, AU22 upper lip
5.5 mm); only their nose motion goes.

Electron, 28 cases, r77 → r78 (cases not listed as in r77; [metrics](facs-r68-reference-base-20261106/r78-au-metrics.txt)):

| Case               | peak (IPD)    | flips (mask vis/total) | edges > 1.8×     | crushed < 0.45    | max stretch | min stretch |
| ------------------ | ------------- | ---------------------- | ---------------- | ----------------- | ----------- | ----------- |
| stress             | 0.304 → 0.178 | 44/487 → 1/9           | 3517 → 346       | 670 → 26          | 9.68 → 3.28 | 0.10 → 0.38 |
| smile / open-smile | as r77        | as r77                 | 0 / 1779 → 1811  | 28 → 34 / 36 → 42 | as r77      | as r77      |
| AU15 / sadness     | as r77        | 0/0                    | 68 → 108         | 0                 | 4.00        | 0.58        |
| AU20 / disgust     | as r77        | as r77                 | 4 → 16 / 40 → 54 | 0                 | as r77      | as r77      |
| AU9                | 0.048         | 0/0                    | 0                | 0                 | 1.31        | 0.71 → 0.54 |

- **Stress pose, guard:** after the per-frame guard 2 inverted triangles remain (r77: 58).
- **Smiles:** the extra crushed edges are where the held nose meets the rising cheek.
- **AU15, sadness, AU20, disgust:** more edges past 1.8× because the carved chin's rest edges are shorter; these are
  lip and chin stretch counts, with no new flips.
- **AU9:** the nose budget also trims the nose wrinkler a little.
- **Solve time per change, median:** 10.5–22.2 ms.

Close-ups:

- [stress pose, 0° and 35°](facs-r68-reference-base-20261106/r78-stress-pose-r77-vs-r78.png) (r77 left)
- [stress pose: lower face, 35°, nostrils from below, clay](facs-r68-reference-base-20261106/r78-stress-closeups-r77-vs-r78.png)
- [neutral chin: front, 35°, clay, from below](facs-r68-reference-base-20261106/r78-chin-contour-r77-vs-r78.png)
- [AU card expanded and collapsed](facs-r68-reference-base-20261106/r78-hud-expanded-vs-collapsed.png)

Sheets (r77 on top):

- [mouth](facs-r68-reference-base-20261106/r78-au-mouth-before-after.jpg)
- [combinations](facs-r68-reference-base-20261106/r78-au-combos-before-after.jpg)
- [35°](facs-r68-reference-base-20261106/r78-au-combos-side-before-after.jpg)

Exact diff: [r78-au-dynamics.patch](facs-r68-reference-base-20261106/r78-au-dynamics.patch) (SHA-256 `931baf98…0406`,
against the r77 state; verified to reproduce all six changed files).

Tests:

- **Real head, stress pose:** nose tip and columella under 1.2 mm, ala under 1.8 mm, upper lip under 4 mm, at most
  4 inverted triangles after the guard.
- **Component:** the AU card folds into the pill, unfolds and remembers its state.

Still open:

- **Nose-to-lip line:** in the stress pose a slightly darker line shows where the held nose meets the lifting upper
  lip (35°).
- **Partitioned soft limit:** not added for upper lip, corner, cheek, chin and brow. The nasal budget and the
  antagonist damping took the stress pose from 9.7× to 3.3×; the remaining limits are per AU.

## 2k. r79 — the chin knobs (mandible core), regional stacking ceilings, feathered nasal hold

Runtime only; the GLB is unchanged. Files: `facial-deformation.ts`, `au-dynamics.ts`, `facs-runtime-controller.test.ts`.

- **Where the two chin knobs are.** Pixels on the low-angle view were mapped back to vertices (a pick render). The
  knobs sit at (±20, −100…−103, z 9–11) mm. They are the two ends of the chin pad's bottom crease, where its flat front
  meets its flat underside. r78 carved at |x| 29 mm, 9 mm too far out, which is why the r78 pinch read as wrong.
- **Why no chin fix showed (r76–r78).** The rigid mandible core was rebuilt from the rest position plus the chin's z
  correction only. The lip correction, which also carries the neutral face fairing, was dropped wherever the core
  weight is 1, and that covers the chin pad. Every rendered pose therefore lost the faired chin, by up to 5.1 mm,
  neutral included. A 20 mm test lift in the fairing did not show in the render either. The core now starts from the
  fully corrected neutral, and so does the chin slide carried with it.
- **Chin shape.**
  - The r78 carve is removed.
  - The neutral fairing's rounding (plain Laplacian) now also covers the bottom crease across its whole width (|x| to
    34–42 mm, 88–124 mm below the eye line); open boundaries stay put.
  - An ellipsoid dome projection was tried while the core bug still hid every chin change. Once the core was fixed,
    the rounding alone gave one U-shaped pad, so the dome is not used.
  - Rest edge lengths: the audit and the probe measure every pose against the posed neutral, which already includes
    the corrected chin, so no separate re-baseline was needed.
- **Regional stacking ceilings.**
  - **Limits:** in IPD, upper lip 0.065, mouth corner 0.14, cheek 0.09, chin 0.09 and brow 0.085, blended by soft
    region weights. The nasal core budget is now 0.022 IPD (1.25 mm; r78 1.2 mm).
  - **Rule:** applied per vertex after the nasal budget, to the muscle motion without the jaw and lip parting. That
    motion may exceed the region's limit only as far as the largest single AU there does; beyond that it saturates
    (C1, at most a quarter more), so no single AU is ever cut.
  - **First extents failed:** the upper-lip region ran across the lip line, and the cheek's inner edge across the
    nasolabial fold. Stress-pose crushed edges went 26 → 92.
  - **Fixed extents:** the upper-lip region is now |x| under 10–16 mm and above the vermilion, and the cheek starts at
    |x| 30–40 mm. Stress crushed: 20.
- **Nasal hold, feathered (C1).**
  - **Under the columella and nostril sills:** the hold runs 14 mm down into the upper lip.
  - **At the alar base:** it runs 8 mm up into the ala, where the cheek lifts.
  - **Into the cheek:** 3–6 mm.
  - **Alae under AU12:** they keep 65 % of the smile's motion (r78: 40 %); AU10 keeps 40 %.
  - **Per-frame budget:** confined to the nose itself (from 48.5 mm below the eye line up). Driven by the feathered
    weights, it put a hard cap in the philtrum and flipped 2 triangles there in the open smile.
  - **Alternatives tried:**
    - 7 mm down everywhere: stress crushed 40.
    - 8 mm up everywhere: crushed 22, but at 35° the nostril closed to a dark slit, which made the line under the
      nose worse.
    - A 7 mm core ramp with a 14 mm sill: 2 flips at the core–ala seam.
- **Smile compression (target ≤ 26):** 34 → 28, not reached. The remaining 28:
  - **14 in the hidden lining** inside the mouth corners;
  - **14 at the inner lower-lid corners:** 0.14–0.17 mm triangles shortened by about 0.1 mm. The per-frame delta mush
    causes them; they are gone with the mush off.
  - **Tried, none kept:**
    - displacement relaxation there: AU7 0 → 6–10;
    - a mush pin there: AU43 54 → 70, stress 20 → 26;
    - 6, 10, 12 or 16 lining rounds: 34–39;
    - lid pull-in 0.2 or 0.5: no change;
    - a wider AU12 inner-lid fade: no change.

Electron, 28 cases, r78 → r79 (cases not listed as in r78; [metrics](facs-r68-reference-base-20261106/r79-au-metrics.txt)):

| Case           | peak (IPD)    | flips (mask vis/total) | edges > 1.8× | crushed < 0.45 | min stretch |
| -------------- | ------------- | ---------------------- | ------------ | -------------- | ----------- |
| stress         | 0.178 → 0.170 | 1/9                    | 346 → 334    | 26 → 20        | 0.38        |
| smile          | 0.159 → 0.158 | as r78                 | 0            | 34 → 28        | as r78      |
| open-smile     | as r78        | 4/59                   | 1811 → 1827  | 42 → 38        | 0.31 → 0.27 |
| AU15 / sadness | as r78        | 0/0                    | 108 → 70     | 0              | 0.58        |
| AU20           | as r78        | as r78                 | 16 → 4       | 0              | 0.57        |
| disgust        | as r78        | 0/0                    | 54 → 48      | 0              | 0.58 → 0.55 |
| AU27           | as r78        | as r78                 | 2037 → 2059  | 20 → 18        | 0.29 → 0.30 |
| all-max        | as r78        | 1/45 → 1/44            | 2309 → 2243  | 44 → 46        | 0.33        |

- **Stress pose, Node probe (mm moved):** nose tip 0.23, columella 0.11, ala 1.28 (r78: 1.0). Under AU12 alone the
  ala moves 1.58 mm, within the 1.8 mm budget.
- **Not in the audit:** AU9+AU10 has 26 crushed edges at the alar crease (r78: 20).
- **Solve time per change, median:** 11.1–24.8 ms.

Low-angle chin (r77, r78, r79 left to right):

- [textured and clay, from below at 35° and from the front](facs-r68-reference-base-20261106/r79-chin-low-angle-r77-r78-r79.png)
- [isophotes and highlights](facs-r68-reference-base-20261106/r79-chin-isophotes-r77-r78-r79.png): cyan lines are 10
  luminance bands; yellow is the brightest 1.5 % of the skin.
  - **r79:** the chin pad's isophotes close as ovals around one highlight.
  - **r77 and r78:** the isophotes kink at both corners; in r78 a bright tail runs down the image-right corner.
- [chin, front, 35° and clay](facs-r68-reference-base-20261106/r79-chin-front-r77-r78-r79.png)
- [stress pose, chin from below](facs-r68-reference-base-20261106/r79-stress-chin-low-r77-r78-r79.png)

Stress pose and smiles:

- [stress pose: front, 35°, nostrils at 30°, lower face](facs-r68-reference-base-20261106/r79-stress-pose-r77-r78-r79.png)
- [under the nose at 35°](facs-r68-reference-base-20261106/r79-stress-nose-r77-r78-r79.png): the nostril stays
  open as in r78. The junction with the lifted lip is a soft shadow, not gone.
- [smile](facs-r68-reference-base-20261106/r79-smile-r78-vs-r79.png)
- [open smile](facs-r68-reference-base-20261106/r79-open-smile-r78-vs-r79.png)

Sheets (r78 on top):

- [mouth](facs-r68-reference-base-20261106/r79-au-mouth-before-after.jpg)
- [combinations](facs-r68-reference-base-20261106/r79-au-combos-before-after.jpg)
- [35°](facs-r68-reference-base-20261106/r79-au-combos-side-before-after.jpg)

Exact diff: [r79-au-dynamics.patch](facs-r68-reference-base-20261106/r79-au-dynamics.patch) (SHA-256 `f0f21153…c5ef`,
against the r78 state; verified to reproduce all three changed files).

Tests:

- **Real head, chin:** while other AUs act, the chin core stays on the corrected neutral (within 0.05 mm). On the r78
  core this test fails at 5.09 mm.
- **Real head, short skin edges:** the stress pose under 40, the open smile under 12, disgust 0 (92 with the first
  r79 ceilings).

Still open:

- **Smile:** 28 compressed edges, not 26 or fewer.
- **Nose-to-lip line, stress pose:** softer, but still visible as a shadow at 35°.
- **AU9+AU10 alar crease:** 26 crushed edges (r78: 20).

## 2l. r80 — detail pass against the 2026-11-11 reference images (eyes, mouth, front baseline)

Runtime, shaders and lights only; the GLB is unchanged. References: `facs-detail-references-20261111/`
(`00-original-front.png`, `01-mouth-details.png`, `02-eye-details.png`; `03-chin-jaw-details.png` compared, not
worked on). The reference README states that the oblique and side panels are AI-inferred from the one front photo
and are not millimetre data, so the front photo decides where they disagree. Files: `portrait-materials.ts`,
`oral-cavity-shader.ts`, `facial-deformation.ts`, `facs-runtime-controller.ts`, `head-preview-controller.ts`,
`head-preview-runtime.ts` and their tests.

**Eyes**

- **Resting lid height.** The authored open eye shows the whole iris; the reference's relaxed lid covers its top.
  Each upper lid now rests 20 % of the way to closed (`RESTING_LID_CLOSURE`).
  - Closure commands (AU43, AU45, AU46) run from there to shut; AU5 lifts the lid back to the authored open height.
  - `getMorphState` keeps the canonical weights. The drawn weights carry the posture, for the head and for the
    lashes, brows and eye shell that follow it, and the closure correctives are re-multiplied on them.
  - The larger eyeball is still drawn at its partner's size only for closure beyond the resting height.
- **Lash line and lower rim.** Head vertices within about 1 mm of the lash roots are marked at load (`lashLine`).
  The upper margin is drawn dark brown; the lower rim's pink (projected conjunctiva) becomes a muted skin tone.
- **Lashes.** The upper lashes are drawn 0.13 mm thick (0.07 mm tubes vanished at portrait scale). Widening the
  lower ones as well read as a dotted line, so they keep their width.
- **Catchlights.** One small soft window per iris; the two large panels read as hard squares.
- **Iris.** Eye albedo × 1.35, so the iris reads dark brown under the lowered lid, not black.
- **Brows.** The painted brow's contrast against the surrounding skin is raised (darkness to the power 1.9, at most
  2.4×) and warmed; brow cards × 0.34. A threshold version, and cards at × 0.15, drew flat marker shapes.
- **Closed lid.** The tarsal micro-lines drop from 20 to 7 µm; at 20 µm they read as heavy waves against the
  reference's smooth lid.

**Mouth**

- **Lips.**
  - The two photo halves met on the midline with a step in tone; in the mouth zone each side now averages with its
    UV-mirrored twin texel.
  - Vermilion: matte (roughness 0.62, 65 % less specular), 60 % toward the reference's hue (brown-mauve upper, rosy
    lower), no texel more saturated than 0.62.
  - Upper lip: one tone from border to mouth line. The photo's own upper lip is shorter than the lip, so its top
    rendered as pale skin over a dark band; 70 % of the upper lip's diffuse light is evened.
  - Mouth line: inner-lip colour (0.20, 0.09, 0.08), was near black.
- **Slightly parted lips (AU25).** With the jaw closed the lower lip drops as a flat lens over the middle of the
  mouth (even to 30 % of the half width, none from 75 %); the upper lip and corners stay. r79 parted corner to
  corner and bared a band of teeth. As the jaw drops (to AU26) the parting returns to the r79 profile; keeping the
  lens there raised the open smile's short skin edges from 8 to 20.
- **Teeth behind parted lips.** Enamel light × 0.3 to 0.48 with the jaw closed (by AU25), rising to 1 with
  AU26/AU27.
- **Nostrils.** The interior mask also takes walls facing the vestibule's centre. Facing its axis alone missed the
  lateral back wall and the sill, which showed as a lit ledge in each hole.

**Front baseline**

- **Skin evenness.** The albedo keeps its fine detail; its hue moves 60 % toward the hue of the surrounding 13 mm
  and 35 % of the 3–13 mm brightness swing is removed. Not on lips, scalp, nostrils, or where the surroundings are
  another tissue.
- **Light.** A fourth, shadowless light from the key side (0.5) lifts the temple and jaw, which were grey; key
  1.6 → 1.7, fill 0.8 → 0.9.
- **Hair.** Skin under strand shafts (not only roots) counts as covered, and covered scalp has no sheen. The pale
  patch at the front of the hair was lit scalp between the forelock strands.

Registered colour samples (11×11 px means at the same pixels of the photo and the registered portrait):

| Point                  | Photo       | r79         | r80         |
| ---------------------- | ----------- | ----------- | ----------- |
| forehead               | 195,148,122 | 181,132,108 | 186,138,112 |
| cheek (image left)     | 215,174,154 | 199,166,151 | 205,173,158 |
| cheek (image right)    | 187,136,110 | 177,129,105 | 180,135,112 |
| under eye (image left) | 178,130,107 | 162,113,91  | 169,120,97  |
| upper lip              | 138,83,71   | 115,68,56   | 119,70,64   |
| lower lip              | 171,102,100 | 165,92,87   | 163,98,96   |
| chin                   | 191,144,124 | 167,127,109 | 176,134,115 |
| jaw (image left)       | 208,171,147 | 154,127,112 | 174,144,126 |
| temple (image left)    | 205,164,135 | 163,125,102 | 179,139,117 |
| neck                   | 170,131,100 | 174,142,118 | 181,148,123 |

Short edges (under 0.45 of their neutral length, Electron, visible + hidden), r79 → r80: smile 28 → 26, stress
20 → 16, open smile 38 → 36, AU6 0 → 2 (two 0.08 mm edges at the inner end of the upper lid). AU43 is measured from the new resting
lid, so its count is not comparable.

Comparisons (reference first):

- live app, FACS 3D page in an isolated profile:
  [whole window](facs-r68-reference-base-20261106/r80-live-app-reference-vs-ui.jpg),
  [viewport](facs-r68-reference-base-20261106/r80-live-app-head-reference-vs-ui.jpg)
- [front: photo, r79, r80](facs-r68-reference-base-20261106/r80-front-reference-r79-r80.jpg)
- [front, eyes](facs-r68-reference-base-20261106/r80-front-eyes-reference-r79-r80.jpg) and
  [front, mouth](facs-r68-reference-base-20261106/r80-front-mouth-reference-r79-r80.jpg)
- mouth details: [r79](facs-r68-reference-base-20261106/r80-mouth-details-reference-vs-r79.jpg),
  [r80](facs-r68-reference-base-20261106/r80-mouth-details-reference-vs-r80.jpg). The parted panel is AU25 0.8.
  r80's two front panels are framed closer than r79's.
- eye details: [r79](facs-r68-reference-base-20261106/r80-eye-details-reference-vs-r79.jpg),
  [r80](facs-r68-reference-base-20261106/r80-eye-details-reference-vs-r80.jpg)
- chin and jaw: [r79](facs-r68-reference-base-20261106/r80-chin-jaw-details-reference-vs-r79.jpg),
  [r80](facs-r68-reference-base-20261106/r80-chin-jaw-details-reference-vs-r80.jpg) (framed wider than the
  reference)

Tests:

- **Real head:** the lids rest at 20 %, AU5 opens past that height, AU43 0.5 lands halfway between rest and shut,
  and the canonical weight stays as commanded.
- **Anatomy:** the AU25 lens (0.9 over the middle, 0 from 75 % out, upper lip 0).
- **Materials:** lash-root margins (upper and lower told apart), upper-lash width, brow and iris tint, the skin
  shader's evenness, twin texel, lash line, matte lips and scalp, and the shaded-teeth term.
- **Changed expectations:**
  - AU6 may leave 2 short visible edges (was 0).
  - The neutral-drift test compares drawn vertex positions; the position attribute no longer equals the drawn
    neutral, because the resting lid is a morph weight.

Still different from the references:

- **Lip shape:** the lower lip's outline is more pointed and the corners turn down a little; the reference's lower
  lip is rounder and fuller. In profile the lips project less than in the inferred side views.
- **Nose:** larger and more hooked in profile than the inferred side views; nostrils larger from the front.
- **Eyes:** the app's are rounder at the outer corner; the lower lashes are barely visible; the iris shows less
  texture.
- **Parted lips:** more of the incisors shows than in the reference.
- **Skin:** smoother than the photo's pores at close range; the image-left jaw and temple are still darker than
  the photo (174 vs 208, 179 vs 205); the neck is lighter.
- **Hair and ears:** the hairline is higher and rounder; the temple groom reads as tufts at close range; the bust
  has no shirt.

## 2m. r81 — lip striations, parted-lip sliver, iris fibres, canthus, skin grain, key-side light

Runtime, shaders and lights. The GLB and its textures are still unchanged, although r81 was cleared to edit them:
every geometry change here is a neutral correction added at load, which is equivalent to editing the base mesh
(the morph targets are deltas) and keeps the installed asset's hash gates. The detail is procedural in the
shaders, so no new texture files ship. This round is not a 1:1 match to the references; what still differs is
listed at the end. Files: `portrait-materials.ts`, `oral-cavity-shader.ts`, `facial-deformation.ts`,
`lip-surface.ts`, `head-preview-controller.ts` and tests.

**Lips**

- **Striations.** Value noise in millimetres of the rest surface, stretched along the lip height: short
  near-vertical grooves 0.45 mm apart and about 5 mm long, a few deeper creases 1.3 mm apart, and a 0.16 mm grain.
  - They act as relief (20 / 35 / 5 µm), as tone (grooves up to 16 % darker and redder) and as roughness (ridges
    take a soft sheen; lip specular cut 45 %, was 65 %).
  - They are tied to the rest surface, so they travel and stretch with the lips in AU25, the smile and AU22 + AU26.
  - Each set fades below 3 px per period, so the registered portrait shows almost none of it.
  - First versions (continuous 1-D stripes with a 0.22 mm waver) read as melting wax and ran onto the skin above
    the lip; the weight is now the lip mask squared.
- **Lower-lip outline.** The tint mask's lower border is a cubic U (was a parabola), and reaches the commissure
  (24 mm; pale untinted rim triangles showed beside it).
- **Lower-lip volume** (`referenceSculpt`). Fuller either side of the middle (0.5 mm forward, 0.2 mm down, 11 mm
  off the midline) and less pointed in the middle of the lower border (0.4 mm up, 0.2 mm back), below the mouth
  line only, so the lip seal is untouched.
  - 0.7 mm, or centred 12.5 mm out, folded skin in the open smile (short visible edges 8 → 16, or 10 more inverted
    triangles).
- **Mouth corners: not lifted.** Any neutral lift from 0.5 mm folded the commissure in the open smile (short
  visible edges 8 → 30, AU12 + AU27 inverted 11 → 15).

**Slightly parted lips (AU25, jaw closed)**

- The lens is narrower and lower: the lower lip drops 0.75 of the 3 mm over the middle 15 % of the half width and
  not at all from 60 % out (r80: 0.9, 30 %, 75 %).
- The mucosal recess follows the same lens; it had opened a slit from corner to corner.
- The lower arch (whatever the jaw morph moves) stays at 12 % light until the jaw drops, so the reference's sliver
  of upper incisors shows over a dark gap.

**Eyes**

- **Iris.** A shader in the eye's own space, centred on the corneal cap: radial stroma fibres (60 and 23 per
  turn), an amber collarette, a limbal ring, iris × 1.45. It applies only to the iris's dark texels; centred on the
  apex alone it striped the sclera on one side.
- **Outer canthus** (`referenceSculpt`). Both lid margins move 18 % closer to the canthal line over the lateral
  8 mm. 30 % left 4 inverted lid triangles under AU6. Lashes, brows and the eye shell take the same offset.

**Skin, light, hair**

- **Pore grain:** normal strength 0.10 → 0.20 and its roughness variation 0.12 → 0.20 (not on the vermilion).
- **Key-side light:** 0.5 → 1.3, warmer (0xffe6d0), from lower and further round (−0.85, −0.1, 0.2). Image-left
  jaw 174 → 195 and temple 179 → 196 against the photo's 208 and 205; cheek and nose bridge within 4.
- **Hair:** covered scalp is near black (it read brown between the front strands), hair roughness 0.5 → 0.75, and
  skin within a few millimetres of the hair falls 30 % into its shade.

Short edges and inverted triangles (Electron, edges under 0.45 of neutral length as visible + hidden; inverted
after the per-frame guard), r80 → r81:

| Pose              | short edges | inverted |
| ----------------- | ----------- | -------- |
| AU6               | 2 → 2       | 0 → 0    |
| AU25              | 5 → 0       | 0 → 0    |
| smile             | 26 → 22     | 2 → 2    |
| open smile        | 36 → 18     | 8 → 4    |
| AU6 + AU12 + AU26 | 20 → 8      | 5 → 2    |
| stress            | 16 → 16     | 1 → 1    |
| surprise          | 4 → 2       | 3 → 3    |
| AU43              | 18 → 18     | 26 → 27  |

- **AU43:** one more inverted triangle at the outer canthus, from the taper; r74 measured this group as hidden
  under the closed lid, and r81 did not re-measure it.

Comparisons:

- lips, closed: [reference vs r81](facs-r68-reference-base-20261106/r81-lips-closed-reference-vs-r81.jpg),
  [r80 vs r81](facs-r68-reference-base-20261106/r81-lips-closed-r80-vs-r81.jpg)
- lips, parted (AU25 0.8): [reference vs r81](facs-r68-reference-base-20261106/r81-lips-parted-reference-vs-r81.jpg),
  [r80 vs r81](facs-r68-reference-base-20261106/r81-lips-parted-r80-vs-r81.jpg)
- [lips at 35°, in the smile and in AU22 + AU26](facs-r68-reference-base-20261106/r81-lips-poses.jpg)
- eye: [reference vs r81](facs-r68-reference-base-20261106/r81-eye-reference-vs-r81.jpg),
  [r80 vs r81](facs-r68-reference-base-20261106/r81-eye-r80-vs-r81.jpg)
- [cheek skin, r80 vs r81](facs-r68-reference-base-20261106/r81-skin-grain-r80-vs-r81.jpg)
- [front: photo, r80, r81](facs-r68-reference-base-20261106/r81-front-reference-r80-r81.jpg)
- sheets: [mouth details](facs-r68-reference-base-20261106/r81-mouth-details-reference-vs-r81.jpg),
  [eye details](facs-r68-reference-base-20261106/r81-eye-details-reference-vs-r81.jpg)

Tests: the sculpt (lower lip, canthus, zero at the lip seal and elsewhere), the narrower AU25 lens, the iris
shader and its centre, the striation, grain and hairline shader terms. No expectation was loosened.

Still different from the references:

- **Lips:** the reference's creases are finer and cross-hatched, and its vermilion border is crisper. The lower
  lip is still more pointed than the reference's round one, and the corners still turn down a little.
- **Parted lips:** the reference's incisors are a continuous pale band; ours show a seam between the two central
  teeth and a darker gap.
- **Eye:** the upper lid is flatter and the eye rounder than the reference's almond; the lashes are far sparser;
  the canthus change is small.
- **Skin:** the grain is noise, not the photo's pores and fine lines; the image-left jaw and temple are still 9–13
  levels under the photo.
- **Hairline:** still higher and rounder than the photo's; no strands were added. The temple hair is unchanged
  apart from the darker scalp.
- **Profile:** nose and lip projection are unchanged.

## 2n. r82 — offline asset re-authoring: reference-projected lips, relaxed AU6, doubled lashes, reference pore tile

The GLB changes for the first time since r70. A deterministic pipeline,
`scripts/facs/metahuman/reauthor-reference-detail.py` (Blender's Python for image IO), rebuilds it from the r70
asset and the reference folder; `install-app-head.ps1` then re-pins the hashes. New asset: revision
`metahuman-multiview-r82`, 66.8 MB, SHA-256 in `correctives.json`. Not done in this round: the mouth-corner lift,
a baked lower-lip sculpt, hairline strands and the temple groom (reasons below).

**In the asset**

- **Lips from the photograph.** The vermilion in the face albedo is re-projected from `01-mouth-details.png`
  (front, closed panel).
  - Mapping is outline to outline: the photo's upper and lower lip borders (measured control points) land on the
    mesh's lip borders, and each lip uses its own contact line. The lips overlap in height (the upper one hangs to
    about −69 mm at the centre, the lower one starts near −66 mm), so a single split line painted lower-lip pink onto
    the upper lip's rim.
  - Tone is calibrated per lip on the registered render (lower lip 162,100,97 against the photo's 171,102,100).
  - Two bugs found by looking at the whole face, both fixed: the parting morph also moves the nose tip by microns,
    so nose-tip vertices were labelled "lower lip" and a lip-coloured patch appeared on the nose; and the mouth
    bag's UV island overlaps the nose tip's texels, so only outer, forward-facing lip skin is written.
- **Outer canthus with AU6 relaxed.** Both lid margins move 18 % closer to the canthal line over the lateral 8 mm
  in the rest mesh; `AU6_L/R/B` give that taper back on the head, lashes, eye shell and brows.
  - With the eye closure rebuilt on the new rest mesh, AU43's inverted triangles drop from 27 to 17.
  - 24 % and 30 % with the same relaxation added 2 short edges each in the smile and the stress pose.
- **Lashes.** 310 → 616: one new lash between each pair of neighbours on a lid, morph deltas interpolated, upper
  lashes 20 % longer.
- **Image-left temple and jaw.** An albedo lift of up to 16 % (half at the temple): jaw 195 → 209 against the
  photo's 208, temple 196 → 209 against 205.
- **Pore tile.** A 128 × 128 height tile cut from the reference cheek (high-pass, made tileable) is written to
  `skin-pore-reference.ts`; the skin's detail normal map is built from it (21 mm per tile, mip-mapped) and replaces
  the random-noise tile.

**In the runtime**

- **Lip relief from the texture.** The procedural striations of r81 are removed. What is darker than its 0.8 mm
  surroundings in the projected vermilion is a crease: it drives a 15 µm bump and the roughness. The lip hue pull
  drops from 60 % to 30 %, and the UV-twin averaging no longer touches the vermilion.
- **Lower-lip sculpt stays a load-time correction** (`referenceSculpt`; its canthus part moved into the asset).

**Morph relaxation for the mouth: tried, not kept**

- The lower-lip sculpt and a corner lift were baked into the rest mesh, with and without giving them back in the
  `AU12_*` deltas. Short visible edges in the open smile (the test's limit is 12; r81 has 10 in Electron):

  | Variant                                                 | open smile |
  | ------------------------------------------------------- | ---------- |
  | corner 0.9 mm + lip 0.9 mm, AU12 relaxed                | 20         |
  | corner 0.5 mm + lip 0.6 mm, AU12 relaxed                | 48         |
  | lip 0.6 mm only, AU12 relaxed                           | 30         |
  | lip 0.5 mm only, baked, not relaxed (Electron, visible) | 18         |

- Relaxing AU12 makes it worse, not better: the smile returns to its old shape while the rest edges it is measured
  against have grown, so the same pose is now more compressed. The AU12 corner lift also fell under its 4.5 mm
  test limit (4.35 mm).
- The rest mesh also feeds the solver's dental-arch and jaw terms, which is why the same sculpt behaves better as
  a load-time correction than baked.
- A real corner lift needs the smile targets re-solved on the new rest shape, not attenuated.

Short edges and inverted triangles (Electron; edges under 0.45 of neutral length, visible + hidden; inverted after
the per-frame guard), r81 → r82:

| Pose              | short edges | inverted |
| ----------------- | ----------- | -------- |
| AU6               | 2 → 2       | 0 → 0    |
| AU25              | 0 → 0       | 0 → 0    |
| smile             | 22 → 22     | 2 → 1    |
| open smile        | 18 → 18     | 4 → 3    |
| AU6 + AU12 + AU26 | 8 → 8       | 2 → 1    |
| stress            | 16 → 16     | 1 → 1    |
| surprise          | 2 → 2       | 3 → 3    |
| AU43              | 18 → 16     | 27 → 17  |

Comparisons:

- lips, closed: [reference vs r82](facs-r68-reference-base-20261106/r82-lips-closed-reference-vs-r82.jpg),
  [r81 vs r82](facs-r68-reference-base-20261106/r82-lips-closed-r81-vs-r82.jpg)
- lips, parted (AU25 0.8): [reference vs r82](facs-r68-reference-base-20261106/r82-lips-parted-reference-vs-r82.jpg),
  [r81 vs r82](facs-r68-reference-base-20261106/r82-lips-parted-r81-vs-r82.jpg)
- [lips at 35°, in the smile and in AU22 + AU26](facs-r68-reference-base-20261106/r82-lips-poses.jpg)
- eye: [reference vs r82](facs-r68-reference-base-20261106/r82-eye-reference-vs-r82.jpg),
  [r81 vs r82](facs-r68-reference-base-20261106/r82-eye-r81-vs-r82.jpg)
- [cheek skin, r81 vs r82](facs-r68-reference-base-20261106/r82-skin-grain-r81-vs-r82.jpg)
- [front: photo, r81, r82](facs-r68-reference-base-20261106/r82-front-reference-r81-r82.jpg)
- sheets: [mouth details](facs-r68-reference-base-20261106/r82-mouth-details-reference-vs-r82.jpg),
  [eye details](facs-r68-reference-base-20261106/r82-eye-details-reference-vs-r82.jpg)

Tests: the shipped asset has 616 lashes of 15 vertices with all 31 targets, a new lash follows the closing lid, and
the pore tile decodes to 128 × 128. The lip-relief, twin-averaging and sculpt expectations follow the new code. No
limit was loosened.

Still different from the references:

- **Lips:** the creases now come from the photo, but they read mostly on the key-lit side; the upper lip is darker
  than the photo (113,68,59 against 138,83,71) and the lower lip glossier. The lower lip's outline and the mouth
  corners are as in r81.
- **Lashes:** twice as many, but short and straight; the reference's are long and swept.
- **Eye shape:** the taper is the same 18 % as r81; the eye is still rounder than the reference's.
- **Skin:** the pore tile is real skin but one repeated 21 mm patch; no fine lines.
- **Hairline and temple groom:** unchanged. Lowering the hairline needs new strands in the 1.1-million-vertex groom,
  which this pipeline does not generate.
- **Eye and skin colour were not re-projected** from `02-eye-details.png` or `00-original-front.png`; only the
  lips, the side lift and the pore tile are reference-derived.

## 2o. r83 — skin detail from the front photo, zonal skin shading, swept lashes, lip tone and finish

Asset pipeline (`reauthor-reference-detail.py`, revision `metahuman-multiview-r83`) and the skin shader. Not done:
the mouth-corner lift (the wide-falloff version also regresses the jaw-open smiles, see below), colour zones and
eye detail re-projected from the photos, hairline and temple groom.

**Asset**

- **Skin micro-detail from `00-original-front.png`.** The registered front photo's detail finer than about 1.5 mm
  (pores, fine lines, freckles) is multiplied onto the albedo's luminance over the whole front of the face (18,477
  triangles, 4.1 million texels, strength 0.9), through the portrait camera of the registered render. Lips and the
  eye apertures are excluded.
  - Only the high-pass is taken. The photo's colour zones and its lighting are not projected: the head's features do
    not sit exactly where the photo's do, so low frequencies would paint the photo's shading in the wrong place.
- **Lashes.** Upper lashes 45 % longer than the source (r82: 20 %), with a slight upward curl (10 % of length) and
  a sweep toward the outer corner (50 % of length), growing with the square of the distance from the root. Morph
  deltas are unchanged, so the bent lashes ride AU43 and AU6 as before.
  - A first version (curl 35 %, sweep 22 %) stood up like comb teeth in the front view.
- **Lip creases on the shadow side.** The lip photo's local contrast (finer than about 5 px) is raised before
  projection, from 1.25× on the lit side to 2.2× on the shadow side.

**Shader**

- **Pores without tiling.** The reference tile is read twice, the second time rotated 31° at 2.3× the density and
  offset; the two never line up.
- **Zones** (`facsSkinZones`): pore strength +70 % on the nose, inner cheeks and glabella; −50 % and stretched on
  lids, under-eye, temples and neck.
- **Finish:** roughness −0.14 on the nose bridge, mid forehead and cheekbone high point, −0.10 on the lower-lid
  rim, +0.07 on the jaw and lower cheek.
- **Subsurface wrap:** on all skin, light bleeds a warm 9 % up to 30° past the terminator.
- **Hue evening** 60 % → 45 %, so more of the photo's own colour variation shows.
- **Upper lip:** half of its top-to-mouth-line gradient is evened around a mid level and the lip lifted 12 %. The
  two-tone split down the middle of the upper lip (r82) is gone.
  - An evening that reached the photo's 138,83,71 at the sample point left the rest of the lip as pale as skin: on
    this head that sample point falls in the mouth-line shade. The point now reads 118,71,61 (r82: 113,68,59).
- **Lower lip:** roughness 0.62 → 0.72 and specular cut 45 % → 75 %; creases also darken the albedo (35 %), so they
  show in the shade.

**Mouth-corner lift by wide-falloff transport: tried, not kept**

- Field: rises over 4–22 mm from the midline, falls over 30–58 mm into the cheek, flat within 12 mm of the mouth
  line; no morph delta touched.
- Result (Electron, short visible edges / inverted triangles after the guard; r82: open smile 10 / 3, AU6 + AU12 +
  AU26 8 / 1):

  | Variant                      | open smile | AU6 + AU12 + AU26 |
  | ---------------------------- | ---------- | ----------------- |
  | 0.6 mm, baked in the GLB     | 14 / 10    | 8 / 7             |
  | 0.3 mm, baked in the GLB     | 14 / 11    | 8 / 7             |
  | 0.6 mm, load-time correction | 14 / 11    | 8 / 7             |

- Closed-jaw poses are unchanged in all three. The same regression at half the amplitude, baked or not, says it is
  not edge strain; something in how the open-jaw commissure is built reacts to any vertical shift of the corner. That
  construction was not investigated in this round.

Short edges and inverted triangles, r82 → r83: identical in all eight poses (AU6 2/0, AU25 0/0, smile 22/1, open
smile 18/3, AU6 + AU12 + AU26 8/1, stress 16/1, surprise 2/3, AU43 16/17; visible + hidden / inverted).

Registered colour samples, r82 → r83 (photo): forehead 186 → 190 (195), chin 177 → 182 (191), image-right cheek
179 → 182 (187), upper lip 113 → 118 (138), lower lip 162 → 161 (171); red channel.

Comparisons:

- skin: [reference vs r83](facs-r68-reference-base-20261106/r83-skin-reference-vs-r83.jpg),
  [r82 vs r83](facs-r68-reference-base-20261106/r83-skin-r82-vs-r83.jpg),
  [mid-face: photo, r82, r83](facs-r68-reference-base-20261106/r83-front-midface-reference-r82-r83.jpg)
- lips: [reference vs r83](facs-r68-reference-base-20261106/r83-lips-closed-reference-vs-r83.jpg),
  [closed, r82 vs r83](facs-r68-reference-base-20261106/r83-lips-closed-r82-vs-r83.jpg),
  [parted, r82 vs r83](facs-r68-reference-base-20261106/r83-lips-parted-r82-vs-r83.jpg)
- lashes: [reference vs r83](facs-r68-reference-base-20261106/r83-eye-reference-vs-r83.jpg),
  [r82, r83 and r83 at 35°](facs-r68-reference-base-20261106/r83-eye-r82-vs-r83.jpg),
  [closed eyes](facs-r68-reference-base-20261106/r83-closed-eyes-r82-vs-r83.jpg)
- [front: photo, r82, r83](facs-r68-reference-base-20261106/r83-front-reference-r82-r83.jpg)

Tests: the shader expectations follow the new terms (two-scale tile, zones, wrap, lip finish, crease contrast). No
limit was loosened.

Still different from the references:

- **Skin:** closer in grain, still softer than the photo at close range; fine lines are faint. Colour zones are the
  r70 texture's, not re-projected.
- **Lips:** the upper lip is darker than the photo at the mouth line; the creases on the image-right half are
  fainter than on the left; the outline and corners are unchanged.
- **Lashes:** swept now, but with the eyes closed they read as a dense dark fringe, heavier than the reference's.
- **Eye shape, hairline, temple groom, profile:** unchanged.

## 3. Evidence

Registered colour samples (21×21 px means, same pixels in the photo and the registered portrait):

| Point              | Photo       | r66 under previous lights | r68 now     |
| ------------------ | ----------- | ------------------------- | ----------- |
| forehead           | 194,147,122 | 144,101,82                | 183,138,115 |
| cheek (image left) | 219,174,149 | 176,120,98                | 199,161,143 |
| chin               | 195,147,126 | 144,97,81                 | 183,139,119 |
| upper lip          | 152,95,81   | 108,73,66                 | 144,97,85   |
| lower lip          | 175,106,103 | 155,108,105               | 176,103,97  |
| jaw (image left)   | 206,169,143 | 135,94,74                 | 151,125,111 |

- [Front: photo / before / after](facs-r68-reference-base-20261106/front-reference-before-after.png),
  [registered r68 portrait](facs-r68-reference-base-20261106/registered-front-r68.png),
  [±65° textured and clay](facs-r68-reference-base-20261106/angles-after.png),
  [AU26 0–100 %, front/65°, textured/clay](facs-r68-reference-base-20261106/au26-contact-sheet.png).
- Captures (isolated profile copies, installed asset hash `209ec47f…` in every report, 0 browser errors):
  `.tmp/m14/facs-diagnosis/visual-baseline/r68-final-au26-{0,25,50,75,100}`.

## 4. Tests

| Check                                    | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --dir apps/desktop test`           | 273 files, **2834 passed** (r71: 274 files, **2837 passed**; r72: 274 files, **2842 passed**; r73: 274 files, **2847 passed**; r74: 274 files, **2848 passed**; r75: 274 files, **2850 passed**; r76: 274 files, **2853 passed**; r77: 274 files, **2854 passed**; r78: 274 files, **2856 passed**; r79: 274 files, **2857 passed**; r80, on d91c983: 283 files, **2965 passed**, 19 skipped as before, 3 new; r81: 283 files, **2966 passed**, 19 skipped; r82: 283 files, **2967 passed**, 19 skipped; r83: the same) |
| `pnpm --dir packages/ipc-contracts test` | 74 passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Typecheck desktop + ipc-contracts        | passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `build:main`, `build:renderer`           | passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Not run: installer build; AU12/AU25/AU27 graded Electron sets, eye closure, gaze, unilateral and reset in this
round (the runtime tests cover them on the installed asset); full-face self-collision.

## 5. Remaining gaps (seen in the evidence)

- **Side skin (r69)**: seams and patches are gone; the sides are now plainer than the photo-sourced front (no
  freckles/colour variation below ~1 cm), and the projected front still carries some stretched photo shading on the
  side of the cheek. The image-left jaw remains darker than the photo (about 150 vs 206).
- **Mouth**: in AU27 the lower incisor tips show slightly at the lower lip; the corners of an open mouth have dark
  rims; in AU12 the lower-lip contact edge is slightly jagged in clay.
- Eyes read slightly rounder and brighter than the photo; nostrils show slightly more; side hair/temple contact
  is painted, not strands.
- Prettier: the anatomy files did not conform before this round either; format before any commit.

## 6. Paths, hashes, rollback

| Item                                  | Path                                                                                                                                    | SHA-256                                                            |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Installed GLB (r69)                   | `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` (64,942,020 B)                                                     | `df368066198d5a17e377e5d87a2e9dd2eb23a041e80faf375f9cadf5b1618611` |
| `correctives.json` (r69)              | same folder                                                                                                                             | `9421392d2ddc12140b255933678bd356a9f9fde745e5d9b73e8ef755fed902e8` |
| r69 GLB copy + blended skin           | `…/metahuman-multiview/20261106-r69/` (`face_basecolor_blended.jpg` `003e0c76…c79b`)                                                    |                                                                    |
| r68 GLB (first install of this round) | `…/20261106-r68/MH_Refit_Semantic.glb`                                                                                                  | `209ec47f…7f7a`                                                    |
| Copy + inputs                         | `D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261106-r68/` (`MH_Refit_Semantic.glb`, `face_basecolor_r66.jpg` `1d842342…42e1`) |                                                                    |
| Editable source (unchanged)           | `…/metahuman-multiview/20261105-r66/MH_Photo_Skin.blend`                                                                                |                                                                    |
| Previous installed asset              | `…/20261106-r68/canonical-r2-installed.glb`                                                                                             | `23d13ca8…63ca`                                                    |

Rebuild (r70): `blend-skin-sides.py -- <beauty glb> <r66 face_basecolor_reference.png> <skin.jpg> <report.json>` (Blender), then
`prepare-refit-glb.py <r66 glb> <canonical r2 glb> <prep.glb> --image face_basecolor_reference=<skin.jpg>`, then
`beauty-refine-glb.py <prep.glb> <final.glb> <report.json>`, then `install-app-head.ps1 -Glb <final.glb> -Revision metahuman-multiview-r70`, then `build:main` and `build:renderer`.

Rollback: reinstall `canonical-r2-installed.glb` with `install-app-head.ps1 -Revision metahuman-candidate-a-r2` and
reverse `incremental.patch` (the semantic code paths are inert without `_FACS_SEMANTIC`, but the lighting, cavity,
lip-colour and inner-lip changes also apply to round 2).
