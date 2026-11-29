# FACS reference reconstruction — ongoing work, 2026-11-05

## Requirement and status

Latest continuation (2026-11-06): r65 removes nasal corrugation with full-surface fairing, and r66 locally rebakes the changed nasal photo registration. The runtime now has anatomical response/posed normals and a Phase 2 jaw/material hotfix. See [the standalone Phase 2 report](M14_FACS_PHASE2_HOTFIX_20261106.md) for the final compensated jaw profile, actual measurements, 1,785 renderer tests, 53 candidate tests, source patch and editable asset hashes. The full likeness objective remains unfulfilled; the installed production asset has not changed.

The nasal-only ray-aligned experiment r64 was insufficient and was rejected visually. r65 instead fairs 3,595 vertices, maximum 1.557 mm, with zero neutral triangle reversals; locked eye/lip/nostril curves stay fixed and maximum frontal vertex shift is 4.533 px. r66 changes the corresponding skin UV region while retaining pose/UV hashes. Its actual-GLB tests initially passed 50/50 in 4.25 s, before the later runtime tests expanded to 53. r67 is an unreviewed material experiment and is not the asset used in the Phase 2 evidence. Eye closure and full photographic likeness still need work.

## Latest geometric volume correction, r62/r63

The user's latest clarification is that the model is acceptable mainly from
the front; **other angles lack volume and contain too many corners**. r61's
material improvement is insufficient for that requirement. The generated
`multiview-v2/right-profile.png` and `oblique-top-support.png` were reopened as
inferred anatomical support, alongside actual gray Electron renders.

`refine-facial-volume.py` repairs the rest surface around both brows, temples,
cheeks, mandibular transitions and the submental/neck junction. The external
visibility support is eroded/diffused across mesh neighbours so smoothing does
not repeat r57's hard-mask triangle inversion. Broad shallow depth fields add
forehead/cheek convexity while reducing the brow ridge. Their ray-aligned
component preserves frontal projection; the separate surface fairing does not.
Named eyelid and lip curves stay fixed, ears and internal mouth are protected,
and brows/lashes/groom follow the rest correction. The source remains editable.

r63 changes **7,898 head vertices**, maximum **4.293 mm**, with **zero neutral
triangle reversals**. Named feature-curve displacement is **0 mm**; all 132
relative head morph fields are preserved to **7.45e-9 m**. The weighted
Laplacian diagnostic decreases **0.2634 → 0.1227 mm**; this measures local
roughness, not anatomical correctness or likeness. Changed vertices' frontal
projection shifts have median/p95/max **1.01 / 5.16 / 14.77 px** and must be
reviewed against the canonical photo. Groom roots move at most **2.581 mm**.

Current geometric candidate:
`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r63/MH_Facial_Volume.blend`
(SHA-256 `b44a46d70e0d275e1cb334753e0732d081776e3fc56d9acdf0306d18bb9b88d6`),
with sibling `MH_Facial_Volume.glb`, **116,466,092 bytes**
(SHA-256 `1c93ff4ebcfac2cece7bc0a4f98d3991ebcde7157447d20c30d7e268b0570bc0`).
Input is r61, not the rejected lid experiments. Geometry report, actual-model
test log and untextured before/after sheet are copied to
`facs-reference-fit-20261105/r63-{facial-volume-report.json,runtime-tests.log,volume-comparison.png}`.

Actual-GLB suite: **50/50 passed, 6.88 s**. Isolated Electron review produced
26 neutral captures: frontal reference plus seven yaw angles in three material
modes, plus top/under views in gray and normal materials. Set
`FACS_AUDIT_PORTRAIT=1 FACS_AUDIT_TEMPLE=1 FACS_AUDIT_VOLUME=1` and use
`capture-candidate-review.mjs mh-volume-r63` with its GLB. Evidence lives at
`.tmp/m14/facs-diagnosis/visual-baseline/mh-volume-r63`. The top capture crops
the upper scalp slightly; it is sufficient for facial contour review, not a
complete crown silhouette gate. A separate capture run
`mh-volume-expressions-r63` produced 12 screenshots for AU12/AU26/AU1 at 100%,
each front/side and overview/close. These are stress checks, not natural pose
acceptance. No new app-package source changes were made by this iteration;
full renderer/typecheck evidence below is earlier, not a new r63 full run.

Visual review confirms smoother temple/cheek surfaces and a less abrupt
submental turn. It also confirms unfinished nose-side rippling, orbital and
perioral shape, eye closure, and some painted jaw boundaries. The full objective
is **not achieved**. Continue sculpting from gray multiview evidence, review
profile depth and silhouette separately from albedo, then revalidate expressions
and texture registration. No new commit or trusted installation has occurred.

## Latest bilateral temple review, r54 to r61

The user clarified that the troublesome region is where both side faces meet
the hair, then emphasized that **all non-frontal views need better volume and
continuous arcs**. Do not interpret the colour repair below as satisfying that
geometric request. Canonical frontal identity remains the target; generated
profiles and top views are inferred support, not measured identity evidence.

`capture-candidate-review.mjs` now has `FACS_AUDIT_TEMPLE=1` alongside
`FACS_AUDIT_PORTRAIT=1`: fixed-radius views at -65/-35/0/35/65 degrees,
with normal materials, hidden strands, and untextured gray skin. The r54
isolation shows a large painted temple seam even though the local skull surface
is continuous. Gray views also expose the separate unfinished geometric issues:
brow/forehead corners, insufficient cheek/temple volume, and abrupt jaw planes.

`repair-temple-transition.py` creates a side-skin gain field from adjacent
frontal skin, blends authored detail across the grazing projection boundary,
and preserves the root bed. In fixed temple vertex bins, frontal/side linear
albedo luminance ratios change from 2.432/2.192 to 1.206/1.089 (r58;
`r58-temple-colour-comparison.json`). This is only a seam diagnostic.
The script tapers 13,838 of 47,749 strands near the temple hairline, keeping
roots fixed. A contact correction seats 879 intermediate strand rings outside
the scalp. Head positions, 132 morph targets and original UVs are unchanged.

r59 exposed a neck colour regression from extrapolating cheek gains. r60/r61
use 467 independent frontal-neck samples and preserve the central frontal neck.
r60's hair audit found 45 newly submerged centre samples; r61 corrects this.
In 47,015 samples on 9,403 temple strands, r61 has **zero samples below the
scalp by 0.3 mm**, minimum signed distance 0.130 mm, and median 2.022 mm
(baseline median 3.023 mm). This is a centre-line diagnostic, not exhaustive
triangle collision certification. Some jaw colour boundaries remain visible.

Current material/groom candidate:
`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r61/MH_Temple_Transition.blend`
(SHA-256 `826f94d773e2c8051ac6765dfcf801944e1c15f18947f0d642da859fbf5b5272`),
and sibling `MH_Temple_Transition.glb`, 116,467,024 bytes
(SHA-256 `40da6a137f632571f589a6289e70d40715cdcf0d3d8abcf210948d740aaabbfe`).
Source is retained r54. New exports are sparsified **in place** after Blender
exits, avoiding a second large raw GLB. Editable blends remain versioned.

Evidence in `facs-reference-fit-20261105/`: `r61-temple-transition-report.json`,
`r61-hair-contact-report.json`, `r61-runtime-tests.log`, and
`r61-temple-comparison.png`. Full captures remain under
`.tmp/m14/facs-diagnosis/visual-baseline/mh-temple-{baseline-r54,r58,r59,r60,r61}`.
r58's smile combination was also rendered from five angles. Runtime suite:
r58 50/50 in 4.97 s; r61 50/50 in 5.72 s. Existing duplicate `testTimeout`
warning remains. Only recipes/capture scripts/assets changed in this continuation;
the previous complete renderer/typecheck results below are not new r61 runs.

Earlier closure experiment r56 removes a small exposed globe gap but still has
an unacceptable dark folded lid; it is **not incorporated in r61**. The r57/r57a
bilateral jaw relaxation aborted before saving on one inverted triangle next to
the ear, caused by a discontinuous external-visibility mask. No candidate was
accepted from those attempts. Preserve the guards; do not just increase bounds.

No new commit, production installation, push, merge or tag. All captures use
isolated profiles. User checks after integration must include both profiles,
oblique/top views, and untextured shape—not just the front photograph.

The user requires the **same Asian androgynous person as `facs-photo-reference/asian-neutral-reference-v1.png`**, including facial proportions, skin, eyes and natural short black hair, with usable FACS expressions in Electron. The user explicitly asked that work continue until this goal is reached. This report preserves the current investigation; **it is not a completion or 1:1 acceptance report**. The active goal remains open. Generated side, back and top references are inferred guidance, not measurements of this person.

Repository: `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`, branch `integration/m14`, base commit `36fbf53`. This work is uncommitted. No push, merge or tag. The live user profile, window dimensions and credentials were not changed. Candidate captures use disposable copied profiles, without API calls. Automatic image fitting as a user-facing feature remains deferred; the scripts below fit this particular asset offline.

The installed production GLB remains unchanged at SHA-256 `23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca`. Candidate injection is a diagnostic bypass **after** the normal installed-asset handler succeeds; it is not evidence that trusted production installation has been completed.

## Corrected geometry and evidence

**User review, image-right lower jaw:** r47 narrows and rounds the anatomical left mandibular corner (+X), addressing the visibly projecting corner and abrupt transition to the chin. 1089 vertices move, maximum total displacement 3.886 mm and maximum inward component 3.667 mm. All 132 relative head morph displacements remain unchanged within 3.73e-9 m; no neutral faces reverse. Camera and image crop remain fixed. [Before/after beside the original](facs-reference-fit-20261105/r47-right-jaw-comparison.png), [geometry report](facs-reference-fit-20261105/r47-right-jaw-report.json). Candidate runtime tests pass 50/50; AU26 and AU12 were captured from front and side and visually inspected. This is a local improvement, not full identity acceptance.

Additional appearance experiments: r43 reduces coarse specular grain but makes the groom too uniformly dark; r44 adds measured colour response but still has incorrect frontal tuft flow and should not be treated as finished hair. r45 increases the skin UV bake to 4096 px. r46 independently rasterizes the projection recipe in UV space; its similar output rules out a large Cycles-only colour discrepancy. Brow appearance remains imperfect. `audit-photo-samples.py` verifies projection UV samples agree with the fixed camera within approximately 0.004 px at the checked brow points. This coordinate check does not prove the visible eyebrow texture is correct. r47 uses the r45 skin, not the experimental r43/r44 groom.

The original image-generation brief requested an 85 mm portrait. A fixed 85 mm perspective camera was registered to the two eye pivots in r7/portrait85. It explains some ear exaggeration in the earlier orthographic review. Camera registration residual is 0.0263 px; this only measures the two anchors and is not a likeness score. The generated photo has no measured camera calibration. The camera is now fixed for subsequent geometry comparisons. [Camera report](facs-reference-fit-20261105/camera-report.json).

The original fitted MetaHuman geometry was recovered from `E:/hairuibo-metahuman/HairuiboFacsHead/Scripts/data/head_r2_fit5.f32`. UE centimetres map to the Blender source using scale 0.01, axis signs `[1,-1,1]`, translation `[0.0005166493,0.0879113930,-1.6367926216]`. This restores anatomical curve-to-vertex correspondence rather than guessing which nearby vertices represent lips and lids. Median nearest-match error is approximately 0.0000523 mm. Selected mapped curves and the original photo tracking are preserved in [visible-curve-map.json](facs-reference-fit-20261105/visible-curve-map.json) and [reference-tracking.json](facs-reference-fit-20261105/reference-tracking.json).

| Candidate | Change                                                                                                                            | Measured result and limits                                                                                                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| r8        | Ears tucked 3 mm, ear height scaled 0.88, chin raised 5.5 mm with smooth local falloff                                            | No new degenerate triangles or reversed neutral faces; head morph deltas preserved to float precision. [Report](facs-reference-fit-20261105/r8-outline-report.json)                                                                                                 |
| r9        | Fit 214 mapped lip controls using a regularized local displacement field                                                          | Per-curve mean projection errors 6.77–11.72 px → 0.13–0.80 px; maximum after fit ≤1.69 px. These are correspondence errors, not independent feature detection or depth accuracy. [Report](facs-reference-fit-20261105/r9-lips-report.json)                          |
| r10       | First eyelid fit                                                                                                                  | Rejected: visible eye protrusions and white patches on blink.                                                                                                                                                                                                       |
| r11       | Fit 124 visible eyelid controls; recess both rigid eye pivots 2 mm; evaluate the fitted field in the closed pose for EyeClose_L/R | Mean curve errors 5.28–11.66 px → 0.47–0.63 px. EyeClose head deltas intentionally change by up to 2.629 mm; other relative pose deltas stay unchanged to float precision. No neutral face reversals. [Report](facs-reference-fit-20261105/r11-eyelids-report.json) |
| r12       | Reduce excessive upper-lip depth while preserving its perspective projection                                                      | 535 vertices, maximum depth correction 1.446 mm, no face reversals; other relative morph coordinates preserved. [Report](facs-reference-fit-20261105/r12-lip-profile-report.json)                                                                                   |

For the upper lid, the visible rim corresponds to `crv_outer_eyelid_edge_*_upper`. For the lower lid, the original `crv_eyelid_lower_*` is appropriate. Using the inner upper curve or both outer curves produces a misleading fit. The saved hybrid mapping records this decision. A fresh arc-length re-audit can differ slightly from the fitting residual because it reparameterizes the updated curve.

The model retains 24,414 head vertices and 132 morph targets. Preservation of morph inventory is necessary but does not establish natural deformation for every possible combination.

## Skin and actual renderer findings

`bake-reference-skin.py` projects the canonical photo through the fixed camera into the existing UV map. Visibility and front-facing weights limit projection; unseen surfaces retain a tone-matched original texture. A low-order normal-based illumination estimate reduces broad photo shading. Original UV coordinates and all pose coordinates are hash-checked before and after. This is approximate inverse rendering, not measured skin albedo.

r13 independently extrapolated RGB lighting. An emission-only albedo render proved the purple nostril, lip and jaw artifacts were already in the baked colour, rather than an Electron lighting bug. **r13 is rejected.** r14 uses bounded scalar illumination and a fixed colour ratio, removing that hue distortion. [Skin report](facs-reference-fit-20261105/r14-skin-report.json). Residual illumination and colour matching still require review.

Electron's existing RoomEnvironment produced a broad gray reflection across the lower iris. Removing eye reflections eliminated the band but also removed the wet appearance. A controlled experiment with compact emissive window panels produced localized moving highlights without the gray band. Applying the same environment to the entire head created excessive facial contrast and was rejected.

`apps/desktop/src/renderer/facs/head-preview-runtime.ts` now retains the original diffuse portrait environment and supplies a separately owned window-reflection PMREM to `MH_Eye` materials. Eye roughness is 0.09, IOR 1.376, with the redundant clearcoat removed. Both render targets and temporary panel resources are disposed with their owner; no new persistent app settings or window changes are introduced. The rebuilt renderer was tested in isolated Electron, including r17 captures. This change is in source and build output, not merely a screenshot override.

## Groom work still in progress

`refine-reference-groom.py` preserves the old groom in the editable source and builds portable tapered mesh strands. r15's straight fibres were too bristly; r16/r17 curved and grouped fibres were too fuzzy. r18 constrains visible front directions using a structure tensor measured from the actual reference. Its 47,735 strands retain all facial pose coordinates unchanged, but the old broad cards still concealed insufficient front scalp coverage.

r19 disabled the cards and exposed a substantial scalp gap. Expanding the forward root bound did not change the eligible samples and did **not** solve the problem; do not repeat that assumption. r20 added UV scalp occlusion and excluded ear geometry; it reduced exposure but did not fully cover the gap. r21 tests a separately baked, masked dark root underlayer beneath the explicit strands, with a narrower ear exclusion and fewer longitudinal segments. These experiments are not final likeness acceptance. Check both temples, ears, back and top before accepting an underlayer; older broad painted scalp masks had contaminated ear UV regions.

## Verification completed

Additional verification at r42:

- Complete renderer suite: **147 files, 1775 tests passed, 63.33 s** (`facs-reference-fit-20261105/r42-renderer.log`); desktop `tsc --noEmit` passed.
- Candidate actual-GLB suite: **50/50 passed, 4.00 s** on `20261105-r42/MH_Rooted_Lashes_portable.glb`. Initial 49/50 exposed the old test's mandatory clearcoat assumption. After explicitly testing the replacement dielectric material, 49/50 exposed a real portability defect: Blender omitted IOR 1.376 and Three loaded 1.5. `sparsify-glb-morphs.py --ior MH_Eye=1.376` now writes the explicit `KHR_materials_ior` extension; the corrected portable asset passes. Both failed logs and the passing log are retained, rather than treating runtime material overrides as export verification.
- r42 isolated Electron metadata review produced **36 captures** for neutral, lips, jaw, four gaze directions and reset. Eye-pivot centre, quaternion and reset assertions passed. AU43, AU5 and AU7 were additionally captured in four views (12 images). Visual review confirms the previous lash-card patches no longer cross the sclera, but closed-lid surface details and overall identity still need improvement.

### Eye-contact and lash repairs, r37–r42

The broad gray lower-eye band was a separate `GEO-EyeOcclusion` surface in front of the skin. Component-isolation captures proved the source. r37 projects its 32 poses onto the globe surface, reduces alpha and darkens the iris; every head pose remains unchanged. The first lash alpha-MASK experiment produced jagged opaque black patches and was rejected. r38 retained smooth alpha coverage and shortened brow tails. Skin calibration now measures the head independently of brows/lashes/contact shells; otherwise translucent cards can bake compensating light streaks into the skin. Residual eyebrow appearance still needs independent review; calibration alone did not resolve it.

r42 replaces the floating lash cards with **310 rooted 3D strands, 4650 vertices and the same 31 follower targets**. Roots interpolate the mapped eyelid vertices and follow the corresponding head poses. The old cards remain hidden and editable in the `.blend`; they are excluded from GLB export. `rebuild-lid-lashes.py` preserves all 132 head poses exactly. `repair-eye-contact.py`, `refine-eye-framing.py` and the updated skin baker preserve intermediate recipes and reports. The current portable export command uses `--alpha MH_Hair=MASK:0.05,MH_Eyebrows=BLEND,MH_EyeOcclusion=BLEND --ior MH_Eye=1.376`; the new geometric lashes use their opaque material.

Current editable candidate: `D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r42/MH_Rooted_Lashes.blend`. Portable candidate: sibling `MH_Rooted_Lashes_portable.glb`. These remain intermediate. Remaining visible gaps include groom flow and grain, eyelid surface/colour, eyebrow appearance, alar crease and ear anatomy. No numerical landmark residual is being used as proof of final 1:1 identity.

### Subsequent findings through r29 (still not accepted)

r22 replaces the overly broad rectangular ear exclusion with an ellipse measured from the fitted ear helix. The earlier rectangle removed legitimate scalp above the ear. The resulting groom has 47,749 strands, 859,482 vertices and 716,235 quads; 4,404 visible front strands use reference-derived orientation. Its scalp root colour and AO are fresh UV bakes. The hidden original cards remain editable. Their unused image-darkening code has been removed: modifying a copied packed Blender Image can leave stale embedded bytes even when the separately saved PNG is correct. [Groom evidence](facs-reference-fit-20261105/r22-groom-report.json).

r23 measures the **actual Electron renderer** with black, white and 0.18 linear-albedo passes, then inverts Three's ACES tone mapping and divides the desired linear radiance by the measured diffuse response. The result is baked into ordinary UV albedo; no camera projection runs in the app. Response linearity p95 is 0.002118 and max 0.010118 in the 8-bit passes. Forehead/left-cheek/right-cheek/chin median reference RGB `[192,145,119] / [215,171,148] / [179,131,108] / [191,143,120]` becomes `[193,147,121] / [215,171,149] / [180,131,108] / [192,143,121]` in that exact view. These are **in-camera colour checks, not an independent likeness score or measured skin reflectance**. [Skin evidence](facs-reference-fit-20261105/r23-skin-report.json).

r25 corrects the iris UV centres to the photo pupil pixels `[782,535]` and `[545,535]` without moving eye geometry or gaze pivots. It also uses a fresh packed texture for brown irises and less harsh sclera; r24's copied packed image had retained stale colour bytes and was rejected. The 36 metadata/gaze captures verify smile, lip press, jaw drop, four gaze directions and reset. Eye pivot centres stay fixed and rotation quaternions match the expected axes. [Iris evidence](facs-reference-fit-20261105/r25-iris-report.json), [metadata evidence](facs-reference-fit-20261105/r25-metadata-report.json).

The first r25 test run was 49/50: the hair test only recognized the previous transparent cards. It now validates either textured cards or opaque, non-morphed strand geometry, retaining density and material checks. The corrected test suite is **50/50 passing in 4.53 s**; desktop typecheck also passes. [Runtime log](facs-reference-fit-20261105/r25-runtime-tests.log), [typecheck log](facs-reference-fit-20261105/r25-typecheck.log). This is a representation-contract update, not visual acceptance.

r26's attempted spherical snapping of the eye contact shell introduced three reversed faces and was rejected before saving. r26a preserves shell depth while extending its outer coverage up to 2.5 mm. It also smooths excessive nasal crease depth by at most 1.005 mm while preserving each frontal vertex projection. Both meshes have zero reversed neutral faces and relative morph deltas are preserved within 1.87e-9 m. Hair roughness/specular are adjusted in the asset, not just in a capture override. [Geometry evidence](facs-reference-fit-20261105/r26a-face-relief-report.json).

r27/r28 reveal why geometry repair alone did not remove the nasal crease: the broad normal-facing fade retained old albedo on the curved nasal sides. Using measured renderer response permits a narrower fade. However, stronger projection exposes gray backdrop contamination on the jaw/ear rim and bright stripes during blink. r29 adds per-texel photo/renderer coverage confidence and excludes the reference eye apertures. It is rejected because its green-over-blue skin test incorrectly rejects pink lips, and globally replacing fallback colour produces seams. r30 permits pink lips, replaces only desaturated contamination, and preserves the scalp root bed.

r31 shortens 211 independent lash cards from their lid-side roots, retaining 45% upper/35% lower longitudinal length. All 31 lash poses are updated consistently, with zero reversed faces and unchanged head pose hash. [Lash evidence](facs-reference-fit-20261105/r31-lash-report.json).

r32 fits lower-face/neck lateral silhouettes in the fixed camera. Across 12 sampled rows, previous edge errors of 2–15 px become **0–1 px**. The head's maximum change is 3.970 mm; morph delta error is 3.73e-9 m and neutral triangle reversals are zero. These colour-mask bounds measure the sampled frontal silhouette only, with approximately pixel-level segmentation uncertainty; they are not a volumetric identity score. [Before](facs-reference-fit-20261105/r30-outline-measure.json), [after](facs-reference-fit-20261105/r32-outline-measure.json), [mesh evidence](facs-reference-fit-20261105/r32-silhouette-fit-report.json).

r33's albedo-only closed-lid render proves the remaining bright stripes are baked into colour. Hiding the eye globe leaves the closed-lid image unchanged, ruling out globe protrusion as their cause. r34 preserves clean authored skin in the folded upper-lid band, where a neutral photo cannot supply reliable colour. The visible bright stripes are removed in Electron; neutral and closed states were inspected. [Skin evidence](facs-reference-fit-20261105/r34-skin-report.json).

r35 fits the hair envelope by bending strands from fixed roots and adds longitudinal UVs/portable anisotropic reflections. Maximum sampled frontal hair-bound error falls from **45 px to 10 px** across 22 rows. The root rings remain exactly unchanged; front tip displacement is capped at 12 mm and smoothly fades toward the inferred rear groom. [Before](facs-reference-fit-20261105/r34-hair-outline.json), [after](facs-reference-fit-20261105/r35-hair-outline.json), [groom evidence](facs-reference-fit-20261105/r35-hair-envelope-report.json). GLB size is 110,390,684 bytes including UVs/tangents. This is still a candidate.

The r35 actual-GLB suite is **50/50 passed, 3.94 s**. A fresh full renderer run after the updated hair test is **147 files / 1,775 tests passed, 67.34 s**, and desktop typecheck passes. An initial attempt used the nonexistent `vitest.config.renderer.ts` and failed before running any tests; the correct command is `pnpm --dir apps/desktop exec vitest run src/renderer`. [Candidate tests](facs-reference-fit-20261105/r35-runtime-tests.log), [full tests](facs-reference-fit-20261105/r32-renderer-retest.log), [typecheck](facs-reference-fit-20261105/r34-typecheck.log).

The r35 44-frame Electron review confirms working graded and combined expressions, but its profile exposes stretched front-photo colour at the temple/ear. **This contradicts final acceptance despite all tests passing.** r36 restricts the tight projection fade to the nasal region and restores authored, tone-matched skin at lateral surfaces and ears. Its output is currently being checked. [r35 capture metadata](facs-reference-fit-20261105/r35-runtime-capture-report.json). Hair specular grain, fringe coverage, ear colour continuity, final multiview review and trusted installation remain open.

| Verification                                                     | Actual result                                                                                                                                                                                                         |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full desktop renderer suite after the eye-reflection code change | **147 files, 1,775 tests passed**, 61.59 s. [Log](facs-reference-fit-20261105/r17-renderer-tests.log)                                                                                                                 |
| Desktop TypeScript                                               | `pnpm --dir apps/desktop typecheck` passed. [Log](facs-reference-fit-20261105/r17-typecheck.log)                                                                                                                      |
| Renderer production build                                        | Passed. [Log](facs-reference-fit-20261105/r17-build-renderer.log)                                                                                                                                                     |
| r18 actual-GLB FACS runtime suite                                | **50/50 passed**, 3.97 s. [Log](facs-reference-fit-20261105/r18-runtime-tests.log)                                                                                                                                    |
| r17 Electron                                                     | 11 states × 4 views, 44 captures: neutral; AU12 0/25/50/75/100; AU4/AU5/AU26/AU43 100; AU6+AU12+AU26. Actual closeups inspected, including blink, raised upper lids and smile side view.                              |
| Reference-camera Electron diagnostic                             | Fixed 1312×1199 portrait, fov 21.905633°, position `[-0.00177337148,-0.01547813788,0.74315798283]` in glTF axes. r17 draws 2,103,342 triangles. CPU render submission timings are **not a GPU frame-rate benchmark**. |

Vitest retains a pre-existing duplicate `testTimeout` warning. No package other than desktop was changed. A passing suite does not prove photorealism, final identity or collision freedom for all FACS combinations. Final groom performance, gaze/metadata checks on the final candidate, production installation, and final visual review remain outstanding.

## Reproduction and continuation

### Storage cleanup requested by the user, 2026-11-05

The user authorized cleaning earlier test artifacts. The batch permanent-delete
command was rejected by automatic tool policy (`blocked by policy`, no additional
reason). D: Recycle Bin capacity is 12,287 MiB, below the 32.47 GiB batch, so the
batch was **not** sent to the Recycle Bin, which could displace existing contents.
Instead, the reviewed artifacts were moved on the same volume into:

`D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/facs-cleanup-pending-20261105`

This is **staging, not freed disk space**. The user can permanently delete that
one directory. The manifest `facs-reference-fit-20261105/cleanup-20261105-manifest.json`
records every original and staged path for 224 old model files and 146 isolated
FACS test profiles (32.47 GiB). Historical report paths to moved binary candidates
are now historical evidence only; consult this manifest if restoration is needed.
Reports, scripts, JSON mappings, screenshots and references remain in place.

Retained editable/export checkpoints are r7 (source mapping), r14 (clean early
source), r47 (jaw-review rollback), r53 (verified combined smile/jaw), r54 (current
upper-lid candidate), and r55b (unfinished closure experiment). The original
MetaHuman source, installed production GLB, canonical photograph and these
checkpoints were protected by **22 before/after SHA-256 checks**, all unchanged.
The test-profile template `electron-runtime/pd` and live user profile are retained.
The original source-texture release is also retained as an earlier rollback.

### Upper eyelid follow-up, r54/r55 (unfinished)

Component-isolation images show that the broad pink upper-eye strip belongs to
the head surface, not lash cards or the eye-contact shell. The original upper
inner rim projects about 8 px below the fitted outer rim near the iris.
`audit-lid-thickness.py` records original/visible boundary positions;
`refine-upper-lid-margin.py` narrows the neutral upper margin toward 1.3 px,
changing at most **1.815 mm**, retaining 132 head targets and zero reversed
neutral triangles. Actual r54 Electron neutral capture improves the aperture.
This is not yet final appearance acceptance.

Closed-pose inspection then found upper-rim overshoot of approximately 13 px
past the lower rim. `repair-lid-closure.py` tests corrections to EyeClose_L/R and
the matching lash followers while preserving neutral and other head poses.
r55a/r55b reduce this overshoot but reveal incomplete closure and a dark raised
strip, so they are **not accepted**. r55 and r55c fail the displacement guard
before saving. Do not use the current closure recipe as a completed fix.
A diagnostic recomputation of posed normals reduces polygonal highlights but
does not remove the geometric/colour defect. Further closure geometry, folded
skin colour and eyelid normals work remains necessary. No production asset was
installed. Use r54 as the neutral improvement baseline and inspect any closure
repair at 0/25/50/75/100 plus gaze and expression combinations.

### Latest user review: right jaw crease and unnatural smile, r49–r53

The user rejected the remaining image-right mandibular corner in r47 and asked
for expression references generated from the original frontal photograph before
repairing the smile. This is additional evidence against final acceptance.

**Diagnosis:** r47/r50 Electron material-isolation captures show that the strong
diagonal jaw line survives with normal and AO maps disabled, and is present in
the unlit albedo. The gray-material surface is substantially smoother. Thus the
visual crease combines a residual abrupt shape transition with an old painted
jaw shadow retained by the grazing-angle fallback. Merely narrowing the jaw did
not remove it. See `facs-reference-fit-20261105/r50-jaw-material-isolation.png`.

`relax-jaw-transition.py` produces r49c from r47: 1,279 external-skin vertices
change by at most **1.964 mm**, with zero reversed neutral triangles and all 132
head targets retained. Relative morph-delta error is below **7.46e-9 m**. The
weighted mesh Laplacian decreases from 0.266 to 0.179 mm; this is a local
smoothness diagnostic, not a likeness metric. Earlier r49/r49a/r49b attempts
were rejected before saving because the unfiltered brush also reached internal
oral geometry and exceeded its 5 mm safety bound. The retained recipe requires
external visibility and leaves the oral cavity out of this smoothing operation.

`bake-reference-skin.py` recalibrates the changed neutral geometry using fresh
isolated Electron black/white/gray passes. r50 still retained a strong albedo
line; r51 reduced it, and r53 removes the remaining grazing-normal rejection
within the local image-right jaw region while retaining visibility and per-texel
confidence checks. UVs and poses are hash-checked unchanged by the bake. The
broader nasal fallback tried in **r48 was rejected** because it restored a dark
outline around the nasal wings; the previous narrow nasal fade is restored.
Side projection remains inferred and must be inspected independently.

Three expression guides are saved under `facs-photo-reference/expressions-v1/`:
closed-lip smile, teeth-visible smile, and relaxed jaw opening. Each was generated
with the built-in image tool directly from the canonical neutral photograph,
preserving identity, framing, pose, hair and lighting. They are inferred design
references, not measurements of this person's muscles, teeth or hidden anatomy.

`audit-expression-landmarks.py` measures the current neutral/AU12/AU6/AU26
positions in the fixed camera. `fit-smile-reference.py` produces r52 by modifying
only **AU12_B/L/R**: a local lip field corrects excessive corner displacement and
a smooth nasal mask reduces alar buckling. Neutral and every non-AU12 head pose
remain byte-identical. Maximum pose correction is **4.358 mm**; no triangles
reverse relative to the old corresponding smile pose. Two approximate manual
mouth-corner residuals decrease from **18.15/18.51 px to 0.27/0.27 px**. These
fit residuals do not establish naturalness; full lip contours, cheek volume,
teeth-visible combinations and eyelids still require review. AU6 remains a
separate cheek/eye control instead of being silently folded into AU12.

The current combined editable candidate is
`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r53/MH_Photo_Skin.blend`,
with the sibling portable `MH_Photo_Skin.glb` (**116,308,164 bytes**). It includes
r49c jaw geometry, r52 smile poses and r53 UV colour. The actual-GLB runtime suite
passes **50/50 in 4.22 s** (r51 also passed 50/50 in 4.63 s). The existing complete
renderer/typecheck evidence above remains applicable to unchanged application
code; this iteration changes asset recipes and candidates, not app code.
No new commit or production installation was made; base commit remains 36fbf53.
The live user profile/window and installed production asset are untouched.

r53's full isolated Electron review completed **44 captures** (11 states,
four views). Neutral, graded AU12, AU4, AU5, AU26, AU43 and the full-strength
AU6+AU12+AU26 combination render successfully. Inspected frontal/side closeups
show a reduced right-jaw crease and reduced smile alar buckling. The full-strength
combination remains an exaggerated stress pose, not a natural-smile reference.
A separate fixed-camera capture at AU6=30, AU12=100, AU25=45, AU26=10 produces a
moderate teeth-visible smile; this is a diagnostic combination, not a new saved
user preset. Remaining visible issues include the overly regular tooth shapes,
alar contour, eye margins and hair texture. These contradict final acceptance.
`capture-candidate-review.mjs` now accepts validated
`FACS_AUDIT_PORTRAIT_WEIGHTS` JSON for reproducible diagnostic combinations.

r53 SHA-256: editable blend
`5de8e8750d16ca8a17e4172cfdab4cba1433cc9e84d52cfc7241be6eb35ac652`;
portable GLB `c2fe8cd902ddcb3a40a00e06ed7354a358b40ab0e77d8d1011cf48d49b54512f`.
Installed asset hash remains
`23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca`.

Outstanding acceptance items remain: overall facial identity, natural combined
expressions, eyelid surface/closure, alar skin continuity, ears, groom flow and
grain, final multiview review, and trusted production installation. Do not treat
the jaw improvement, generated images or passing runtime suite as final 1:1
acceptance.

Use Blender `D:/blender/blender.exe` 5.2.1 LTS and its bundled Python `D:/blender/5.2/python/bin/python.exe`. Run scripts with `--background --factory-startup --disable-autoexec --python-exit-code 1 --python SCRIPT -- ...`. Fresh versioned output directories live under `D:/hairuibo-3d-assets/facs-head/metahuman-multiview/`; never overwrite the original source.

Geometry chain: `register-portrait-camera.py` → `fit-face-outline.py` → `audit-identity-curves.py`/`fit-feature-curves.py` for lips and hybrid eyelids → `refine-lip-profile.py`. Current skin input is `20261105-r12/MH_Lip_Profile.blend`; r14 skin source is `20261105-r14/MH_Photo_Skin.blend`. Groom variants should be regenerated from r14, not cumulatively applied to an already groomed candidate. Inspect each script's argument header.

Export raw GLB then run `sparsify-glb-morphs.py RAW FINAL --alpha MH_Hair=MASK:0.05,MH_Eyebrows=BLEND,MH_Eyelashes=BLEND,MH_EyeOcclusion=BLEND`. Export eye material corrections into a final portable asset as well if equivalent appearance is required outside this app; the current window environment is application-side.

Set `NODE_OPTIONS=--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs` for Node tests/capture setup, preserving Electron's own ABI. `verify-candidate-runtime.mjs ABSOLUTE_CANDIDATE_GLB` creates and removes a temporary copy of the existing actual-model suite. Set `FACS_REVIEW_GLB` and run `capture-candidate-review.mjs unique-label` for the isolated Electron review. `FACS_AUDIT_PORTRAIT=1` captures the fixed reference camera; `FACS_AUDIT_METADATA=1` checks metadata controls and gaze; diagnostic `FACS_AUDIT_LOOKDEV` modes override materials only inside that temporary session. Do not use look-development overrides as evidence of persisted fixes.

Final user checks, once an integrated candidate is ready: **数据库 → 表情库 → 3D 编辑**; neutral front alongside the canonical photo; rotate both profiles, back and top; test AU12 at 0/25/50/75/100, AU5, AU43, AU26, and AU6+12+26; test left/right isolation and all four gaze directions; reset and confirm the same neutral appearance returns. Verify no visible eyeball protrusion, lip/teeth separation artifact, floating hair, scalp patch, ear contamination or texture seam. Current remaining likeness work must be resolved before requesting final acceptance.
