# FACS reference identity fitting — r7 checkpoint, 2026-11-05

The user's final requirement is **“对照参考图1：1复刻，这是最终目标”**. The original Asian androgynous frontal reference defines the person's identity, facial proportions, skin appearance and natural short black hair. Generic realism and functioning sliders are insufficient. This requirement and the remaining work are recorded in [identity-fit-target.json](facs-photo-reference/identity-fit-target.json).

**r7 is unfinished and is not a 1:1 result.** The candidate corrects one measured proportion issue: the nasal base was too low in the pupil-registered comparison. Ears, jaw/chin, lip contact shape, eyes, skin, brows and groom still need work. Generated side/back/top views remain inferred guidance. A single frontal image cannot establish literal accuracy of unseen geometry or the source camera parameters.

![Original reference, previous r6, current r7](facs-identity-refit-20261105/reference-r6-r7.jpg)

## Change and evidence

Added `scripts/facs/metahuman/fit-nose-placement.py`. It reads the registered r6 source, applies a compact 5.5 mm upward displacement to the nose with smooth transition into adjacent skin, updates local normals, and applies the same displacement to every head pose. No remeshing, UV replacement, camera adjustment, texture change or lighting change was used. The defined lip region (`z <= -0.059 m`) and eye region (`z >= -0.008 m`) remain fixed. The script saves a fresh editable source and exports a review GLB; it never installs it.

Manual reference subnasale: approximately `(665,715)` px, uncertainty ±3 px. The selected corresponding model surface point was `(665,740)` and now projects to `(665.000,717.126)` in the same 1312 × 1199 review camera. This is **tracking the edited surface point**, not independent detection of the final landmark and not a facial likeness score. The full render was inspected alongside the reference; nostril shape/depth and complexion still differ.

| Check                                      |      Result |
| ------------------------------------------ | ----------: |
| Head vertices affected                     |       3,997 |
| Maximum neutral displacement               |      5.5 mm |
| Head morph targets retained                |         132 |
| Maximum relative morph displacement error  | 3.7253e-9 m |
| Degenerate triangles before / after        |       0 / 0 |
| Face normals reversed relative to original |           0 |
| Source file unchanged                      |         Yes |

[Build measurements](facs-identity-refit-20261105/nose-fit-report.json). No claim is made about every possible expression intersection.

## Verification and artifacts

The final r7 GLB passed the existing actual-model runtime suite: **50/50 tests, 4.08 s**. A temporary sibling of `facs-runtime-controller.test.ts` substituted only candidate bytes and was removed afterward. [Test log](facs-identity-refit-20261105/nose-r7-candidate-tests.log).

Actual Electron validation used a copy of the isolated seed profile, not the live profile: the standard 11 states × 4 views and AU9/AU10/AU38/AU39 at 100% × 4 views, **60 screenshots total**. Neutral, nose-wrinkle front and upper-lip-raise side were visually inspected. [Neutral](facs-identity-refit-20261105/neutral-front-close.png), [AU9](facs-identity-refit-20261105/au9-100-front-close.png), [AU10 side](facs-identity-refit-20261105/au10-100-side-close.png), [runtime summary](facs-identity-refit-20261105/runtime-summary.json). The runtime still drives the nasal poses; shape/likeness remains subject to visual refinement.

No application package source changed. The renderer suite and desktop typecheck had passed immediately before this checkpoint (1,775 tests in 147 files, 60.60 s; `tsc --noEmit` passed), as recorded in [the r6 report](M14_FACS_MOUTH_REFINEMENT_20261105.md). Those full checks were not repeated for this Python-only fitting change; the candidate-specific runtime suite was rerun. Python syntax validation also passed. Existing Vitest duplicate `testTimeout` warning remains.

Candidate files:

- `D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/MH_Nose_Fit.glb`, 41,278,036 bytes, SHA-256 `984fa0a08447a1c08ffd11c2c95f716153015262c0d976eb1c8f8d6169d13dc4`.
- `D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/MH_Nose_Fit.blend`, SHA-256 `2262e37dca6c0d15ce2a1130456561486a8decdf3ca88d6b78be336911ee55bc`.

The installed production asset remains unchanged. Captures inject candidate bytes after the real asset handler has validated its installed baseline, retaining its sealed AU contract; this demonstrates renderer compatibility, not trusted production installation. Raw captures are in `.tmp/m14/facs-diagnosis/visual-baseline/mh-nose-fit-r7/` and `mh-nose-actions-r7/`.

## Reproduce and continue

Repository: `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`, branch `integration/m14`, baseline commit `36fbf53`. This checkpoint is uncommitted; nothing was pushed, merged or tagged. New files comprise the fitting script, target JSON, this report and its evidence directory.

Run `D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/facs/metahuman/fit-nose-placement.py -- REGISTERED_R6_SOURCE FRESH_OUTPUT_DIRECTORY`. Input is `20261105-r6/registered/MH_Multiview_Registered.blend`. Then run existing `sparsify-glb-morphs.py` on the raw output with `--alpha MH_Hair=MASK:0.05,MH_Eyebrows=BLEND,MH_Eyelashes=BLEND,MH_EyeOcclusion=BLEND`.

For Electron, follow the copied-profile harness instructions in the r6 report, set `FACS_REVIEW_GLB` to r7, and run `capture-candidate-review.mjs` with a fresh label. The second capture used `FACS_AUDIT_CASES=AU9,AU10,AU38,AU39`. All captures ran locally without API generation calls or live-window resizing.

Manual review: open **数据库 → 表情库 → 3D 编辑** in an isolated candidate session, reset AUs, compare the nose-to-eye and nose-to-mouth spacing to the original, then test **AU9, AU10, AU38 and AU39 at 0/50/100%** from front and both profiles. Test AU12 and AU26 together afterward, reset, and confirm the same neutral face returns. Captures cover 100% nasal controls; the intermediate 50% nasal checks remain for manual review.

Continue geometric identity fitting before fine texture polish. First compare ear projection and chin/jaw contour while accounting for the unknown photograph camera; then resolve neutral lip contact shape and eyelid anatomy. Skin colour/detail, iris/cornea, brows and strand flow must be matched and checked in Electron as well as Blender. Final acceptance requires the same person's appearance, functioning expressions and user visual review; do not promote this checkpoint based only on tests.
