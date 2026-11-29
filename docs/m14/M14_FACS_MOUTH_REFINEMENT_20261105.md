# FACS mouth refinement checkpoint — 2026-11-05

The r6 candidate removes the obvious upper-lip dots and lower-lip triangular seams seen in r4, and moves/narrows the mouth toward the original frontal reference. It is **not yet a photorealistic or 1:1 reconstruction**. The neutral lip contact shape, eyes, complexion, face outline and groom still differ. This checkpoint has not replaced the installed production asset.

Repository: `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`, branch `integration/m14`, baseline commit `36fbf53`. Changes remain uncommitted; no push, merge or tag. The live profile and window dimensions were not changed. No model-service calls were made.

## Reference and comparison

Original identity reference: `docs/m14/facs-photo-reference/asian-neutral-reference-v1.png`. The original frontal photograph governs identity. Generated profiles, back and top views under `multiview-v2/` are inferred design guidance, not a scan or calibrated multiview capture.

![Original reference, r4, r6; identical crop coordinates below](facs-mouth-refinement-20261105/reference-before-after.jpg)

The two model images use the pupil-registered orthographic review camera. The reported eye-pivot anchor residual is 0.0674 px; this only describes camera registration, not facial likeness. All mouth crops use the same image rectangle `(540, 740, 270, 150)`. Photo and Blender lighting are different. Actual Electron appearance is documented separately below.

## Root causes and changes

1. **Outer-lip mesh folding.** Triangular marks remained in clay renders without the original textures, AO or normal map. At one diagnostic ray, the surface occurred at Y = -0.01854798, -0.01851656 and -0.01850681 m, with the middle face reversed. These are overlapping local folds, not a missing UV island. Recomputing normals alone did not fix them.
2. **Stale baked AO.** After repairing the folds, some black dots/lines remained. Disabling the normal map did not remove them; bypassing the AO vertex colours did. The old AO bake had darkened exterior samples around folded geometry. Only front-visible exterior lip samples were reset; oral-cavity shading was retained.
3. **Mouth placement.** With pupils aligned to the photograph, the mouth was too low and wide. Approximate manual landmarks (±3 px) gave reference corners `(578,807)/(759,809)` versus pre-placement `(569,825)/(763,826)`, and centre `(670,807)` versus `(666,820)`. A small local deformation narrowed and raised the mouth. This is a manual adjustment, not automatic image fitting.

New tools:

- `scripts/facs/metahuman/refine-lip-surface.py`: local 20-iteration linear smoothing around diagnosed folds, applied to every head shape key; protects the central contact region; rebuilds local normals; clears stale exterior AO. Rejects remaining diagnosed folds before export.
- `scripts/facs/metahuman/fit-mouth-landmarks.py`: local width factor 0.93, X shift +0.55 mm and Z shift +3.1 mm, with upper/lower lip height adjustment and smooth falloff. Applies the same neutral displacement to every pose of the head and teeth, keeping their relative pose displacements.
- `scripts/facs/metahuman/audit-lip-refinement.py`: independent read-only comparison of r4 and r6 using the same original vertex region. Verifies topology and the 132-target head contract.
- This report and `docs/m14/facs-mouth-refinement-20261105/` evidence.

No application package source or installed production asset was modified in this checkpoint. Existing sparse-export, reference-registration and copied-profile capture tools were reused. Earlier reconstruction files are described in [the preceding report](M14_FACS_MULTIVIEW_RECONSTRUCTION_20261105.md).

## Measured results

| Check                                                                          |      Before |     After |
| ------------------------------------------------------------------------------ | ----------: | --------: |
| Front-accessible outer-lip fold triangles, neutral pose, original fixed region |          89 |         0 |
| Degenerate head triangles                                                      |           0 |         0 |
| Head morph target names/count                                                  |         132 |  Same 132 |
| Head topology                                                                  | r4 topology | Identical |
| Contact-region vertices displaced by fold repair                               |           — |         0 |
| Exterior AO vertices corrected                                                 |           — |       200 |

The fold repair affects 563 vertices, with maximum neutral movement 1.787 mm. Its maximum change to a morph displacement is **3.524 mm**: this stage does change local expression surfaces and must not be described as preserving every displacement. The subsequent mouth-placement stage affects 7,054 head vertices and 4,613 teeth vertices, with maximum moves 3.957/3.902 mm. That second stage preserves relative morph displacement to floating-point error, at most `3.7253e-9 m`.

Evidence: [independent final audit](facs-mouth-refinement-20261105/lip-audit.json), [fold/AO repair report](facs-mouth-refinement-20261105/lip-report.json), [placement report](facs-mouth-refinement-20261105/mouth-fit-report.json). The zero-fold result applies to the stated neutral outer-lip region; it is not a certificate that every expression is free of intersections.

Actual Electron maximum head displacement:

| Input                       |                       Movement |
| --------------------------- | -----------------------------: |
| Neutral / AU12 0%           |                           0 mm |
| AU12 25% / 50% / 75% / 100% | 4.36 / 8.72 / 13.09 / 17.45 mm |
| AU4 100%                    |                        8.36 mm |
| AU5 100%                    |                        4.60 mm |
| AU26 100%                   |                       17.85 mm |
| AU43 100%                   |                       10.04 mm |
| AU6 + AU12 + AU26, all 100% |                       17.22 mm |

These values demonstrate functioning, graded controls, not anatomical or likeness acceptance. [Runtime summary](facs-mouth-refinement-20261105/app-runtime-summary.json).

## Assets and reproduction

Latest candidate directory: `D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r6/`.

| Asset                                                                                    | SHA-256                                                            |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `MH_Mouth_Fit.glb` (41,262,712 bytes)                                                    | `e56207e044d124adcd2a8884106d73b2c85aecaac698492364cefce9e3ba0d0d` |
| `MH_Mouth_Fit.blend`                                                                     | `cb334ee88168e585b842275ff1a15be809be03bf001fe9f1edfb81f7ee1f7731` |
| Unchanged installed `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` | `23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca` |

Editable, reference-registered source: `20261105-r6/registered/MH_Multiview_Registered.blend`. All paths above are local artifacts, not packaged repository binaries.

Build sequence: r4 `MH_Multiview_Hair.blend` → `refine-lip-surface.py` → r5b `MH_Lip_Repair.blend` → `fit-mouth-landmarks.py` → r6 `MH_Mouth_Fit.blend` and raw GLB → existing `sparsify-glb-morphs.py` → final GLB. Each repair takes `SOURCE.blend OUT_DIR` after `--`; always use a fresh directory. Run Blender with `--background --factory-startup --disable-autoexec --python-exit-code 1`. Blender executable: `D:/blender/blender.exe` (5.2.1 LTS).

Sparse export arguments:

```text
--alpha MH_Hair=MASK:0.05,MH_Eyebrows=BLEND,MH_Eyelashes=BLEND,MH_EyeOcclusion=BLEND
```

Independent audit takes `BEFORE.blend AFTER.blend REPORT.json` after `--`. To repeat the Electron review, from the repo root:

```powershell
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:FACS_REVIEW_GLB='D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r6/MH_Mouth_Fit.glb'
node scripts/facs/metahuman/capture-candidate-review.mjs unique-r6-review-label
```

The harness requires built desktop artifacts and the existing isolated seed profile `.tmp/m14/electron-runtime/pd`. It copies that seed, substitutes candidate model bytes after the real sealed-asset handler succeeds, and captures the actual renderer. This tests candidate parsing, rendering and FACS compatibility, **not production asset trust/install acceptance**. It does not use or resize the live app. Raw r6 captures: `.tmp/m14/facs-diagnosis/visual-baseline/mh-mouth-fit-r6/`.

## Verification

| Verification                                               | Result                                           |
| ---------------------------------------------------------- | ------------------------------------------------ |
| Fresh desktop renderer suite with installed baseline asset | 147 files, 1,775 tests passed; 60.60 s           |
| Fresh desktop typecheck                                    | Passed, `tsc --noEmit`                           |
| Existing actual-GLB runtime suite with r6 candidate bytes  | 50/50 passed; 3.96 s                             |
| r6 actual Electron capture                                 | 11 states × 4 views = 44 screenshots             |
| Neutral Blender audit                                      | 89 → 0 diagnosed folds, topology/names preserved |

Logs: [renderer](facs-mouth-refinement-20261105/mouth-renderer-tests.log), [typecheck](facs-mouth-refinement-20261105/mouth-typecheck.log), [candidate](facs-mouth-refinement-20261105/mouth-r6-candidate-tests.log). The candidate run reused `facs-runtime-controller.test.ts` in a temporary sibling file, changing only model bytes; that file was removed afterward. Texture decoding is stubbed in that unit suite, so the screenshots are necessary. Vitest still reports the pre-existing duplicate `testTimeout` configuration key.

Selected actual-app evidence: [neutral](facs-mouth-refinement-20261105/neutral-front-close.png), [full smile](facs-mouth-refinement-20261105/au12-100-front-close.png), [jaw side](facs-mouth-refinement-20261105/au26-100-side-close.png), [blink](facs-mouth-refinement-20261105/au43-100-front-close.png), [combined expression](facs-mouth-refinement-20261105/au6-au12-au26-100-front-close.png). Blender additionally rendered neutral, AU12/AU26/AU24 at 50% mouth close-ups. This is sampled visual coverage, not all combinations.

## Remaining work and exact manual checks

The registered comparison still shows an overly dark/open-looking lip contact line and different lip curvature. Eyes in Electron remain grey and lack convincing corneal reflections. A diagnostic explicit environment-map intensity of 2 with several rotations brightened the eyes but made them cloudy; those changes were rejected and were not saved into application code or the candidate. Simply increasing reflection brightness is insufficient. Skin/eyebrows and short-hair strand flow also still need reference matching. Full-rig corrective recovery and automatic image fitting remain outside this checkpoint; the existing joint-baked rig's corrective limitations remain as documented previously.

For the next engineer: continue from r6, first inspect the neutral lip contact surface/inner-lip exposure and its shading before changing texture colour. Resolve cornea/iris/tearline geometry and material transfer in Electron; do not assess only Blender renders. Then fit skin and groom with the original front as the identity anchor. Preserve the 132-target contract and check expressions after every geometry change.

For manual review in an isolated candidate session:

1. Open **数据库 → 表情库 → 3D 编辑**. Reset AUs and the camera. Compare the neutral mouth to the photograph and the before/after sheet; inspect remaining contact-line darkness and corner shape.
2. Set **AU12** to **0, 25, 50, 75, 100%**. Check graded movement, lip continuity and teeth position from front and side. Return to 0 and verify neutral restoration.
3. Test **AU24 at 50/100%** and **AU26 at 50/100%**. Look for lip penetration, tooth exposure and mouth-corner seams. Check **AU6 + AU12 + AU26** together at 100%.
4. Test **AU4/AU5 at 100%** and **AU43 at 100%**. Inspect brow attachment and eyelid closure. Observe eye materials from both front and oblique views.
5. Rotate through both profiles, back and top. Judge reference resemblance separately from control responsiveness. Record the exact AU values and view for any defects.

The ordinary live app still loads the unchanged installed asset. r6 is a review candidate; passing the numerical tests does not make it a finished replacement.
