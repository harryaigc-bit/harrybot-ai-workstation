# FACS multiview references and reconstruction checkpoint — 2026-11-05

## Status and scope

The requested left profile, right profile, back and overhead references have been generated from the original fictional Asian androgynous portrait. Reconstruction has started on an isolated, editable MetaHuman candidate. Local geometry defects and brow attachment were repaired, painted hair contamination was removed, hair coverage was revised, and the exported candidate was exercised in Electron.

**This is a work-in-progress checkpoint, not an accepted photorealistic likeness or an installed replacement.** The mouth contour, remaining lip marks, eye shading, skin appearance and groom still differ from the reference. Automatic image-to-FACS fitting remains deferred, as requested. No live profile, application window size or installed asset was changed.

Repository: `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`, branch `integration/m14`, baseline commit `36fbf53`. These additions are uncommitted. No push, merge or tag was performed. The prior diagnosis is [M14_FACS_METAHUMAN_REVIEW_20261105.md](M14_FACS_METAHUMAN_REVIEW_20261105.md).

## References and source of truth

![Reference sheet](facs-multiview-reconstruction-20261105/reference-sheet.jpg)

The original front is [asian-neutral-reference-v1.png](facs-photo-reference/asian-neutral-reference-v1.png), SHA-256 `2be0aaf17460dbe8e81e99107a03be77b1e71964cd3795151c5e522b0381a14c`.

Full-resolution generated views:

- [Left profile](facs-photo-reference/multiview-v2/left-profile.png)
- [Right profile](facs-photo-reference/multiview-v2/right-profile.png)
- [Back](facs-photo-reference/multiview-v2/back.png)
- [Top](facs-photo-reference/multiview-v2/top.png)
- [Oblique top, supplementary only](facs-photo-reference/multiview-v2/oblique-top-support.png)

Built-in image generation was used with the original front supplied as an image reference. Exact prompts and decisions are preserved in [generation-prompts.json](facs-photo-reference/multiview-v2/generation-prompts.json) and [reference_manifest.json](facs-photo-reference/multiview-v2/reference_manifest.json). The initial overhead result was oblique, so a second true-overhead image was generated.

The generated views infer unseen anatomy; they are not scans or independent photographs of a measured head. Nose/chin and ear differences between profiles must not be forced into incompatible hard constraints. The original front controls identity; other views guide depth and hair design. Side/back/top metric registration remains pending.

Blender convention: metres, +Z up, -Y front, +X image-right in the front view. The front review camera anchors the projected eye pivots to photo pupil coordinates `(545,535)` and `(782,535)` at 1312×1199. Projection residual is **0.0675 px**, using 4171.68 px/m and orthographic width 0.314502 m. This measures camera registration, **not likeness**; eye pivots only approximate optical pupil landmarks.

## Source model and evidence-driven repairs

Read-only source:
`D:/hairuibo-3d-assets/facs-head/metahuman-v1/20261104-r2/MH_FacsHead_A_hair.blend`

SHA-256: `4dc232d6bde13463e823279170fdc52d208ede7713569dec3810f3e75dda35b8`.

### Geometry and eyebrow attachment (r3)

The brow spikes persisted when eyebrow cards were hidden and when only the head was rendered. Visible folded triangles in the head were therefore part of the cause. Earlier repairs based only on averaged vertex normals missed some defects. The revised detector also examines front-visible triangle orientation in neutral, AU4 and eye-closure poses.

A fixed, local linear relaxation is applied to neutral and all 132 head poses, preserving topology, UVs, names and linear relationships. It intentionally changes a small portion of the morph displacement fields; it does not claim to preserve all original displacements unchanged. Brow vertices are reattached through surface-triangle barycentric coordinates and posed triangle normals instead of four-nearest-vertex translations.

| Measurement                               |   Before | Candidate |
| ----------------------------------------- | -------: | --------: |
| Head morph target count                   |      132 |       132 |
| Eyebrow morph target count                |       79 |        79 |
| Brow nearest-surface median distance      | 2.528 mm |  0.650 mm |
| Brow nearest-surface P99 distance         | 5.999 mm |  0.650 mm |
| Brow maximum distance                     | 8.201 mm |  0.650 mm |
| Degenerate neutral triangles              |        0 |         0 |
| Vertices edited by local head repair      |        — |       242 |
| Maximum neutral vertex move               |        — |  3.346 mm |
| Maximum change in head morph displacement |        — |  0.912 mm |

Distances include transparent parts of brow cards, so they are not measurements of visible hair alone. A separate audit confirmed a maximum of approximately 0.650 mm in neutral, AU1 and AU4, with zero brow vertices over 2 mm in those poses. The original source hash was unchanged.

Brow spikes were removed in inspected neutral/brow/blink renders. Upper-lip speckling was reduced, but residual dark marks and an incorrect lip contour remain visible in the actual app. Do not mark the mouth repair complete.

Evidence: [stage1 report](facs-multiview-reconstruction-20261105/stage1-report.json), [independent geometry audit](facs-multiview-reconstruction-20261105/geometry-audit.json).

### Hair and ears (r4)

The previous `face_basecolor_hair` image painted a continuous dark scalp region across some ear UVs. Restoring the existing unpainted `face_basecolor.jpg` removed the dark ear contamination and hard painted hairline, but exposed gaps in the existing groom. Two modest offset layers of the authored hair cards were added; maximum offsets are 0.289 and 0.424 mm. All FACS mesh/shape-key coordinate bytes remained identical to r3 during this step.

An Electron comparison of hair alpha thresholds 0.35, 0.15, 0.05 and blended transparency showed that 0.35 discarded too many faint strands. The review export uses **MASK 0.05**. Blended transparency was visually softer but was not selected because that short comparison does not establish sorting stability across all angles. This remains the original groom with density adjustments, not a newly sculpted photo-matched haircut.

Evidence: [hair report](facs-multiview-reconstruction-20261105/hair-report.json), [runtime summary](facs-multiview-reconstruction-20261105/runtime-summary.json).

![Reference and current candidate](facs-multiview-reconstruction-20261105/reference-vs-candidate.jpg)

The comparison above is a registered Blender render; actual Electron screenshots are separately linked below. Lighting/material differences are deliberately visible rather than corrected in a paint-over.

## Artifacts

Primary candidate, **not installed**:

`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r4/MH_Multiview_Hair_mask005.glb`

- 41,258,892 bytes, under the application's 64 MiB limit.
- SHA-256 `d3b63311a6d05b06c582c630cb56f5ccf6d260e9494ce1033d6cc64c16976379`.
- 132 head targets, 282 total target bindings across head/followers, two rigid eye pivots.
- Sparse export reports a maximum discarded position magnitude below 0.020 mm.

Editable model:
`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r4/MH_Multiview_Hair.blend`

Editable model with packed references, five review cameras and an additional pupil-registered front camera:
`D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r4/registered-v2/MH_Multiview_Registered.blend`

All deliverable sizes and hashes: [artifact-manifest.json](facs-multiview-reconstruction-20261105/artifact-manifest.json). The `.blend` uses Blender's dithered card rendering; the GLB alpha-cutoff selection is an explicit export step.

The installed production GLB still has SHA-256 `23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca`.

## Validation and limits

All Electron runs used a copied profile under `.tmp/m14/electron-runtime/`; no API generation calls were made.

The initial candidate test failed to load because the test harness substituted a new `assetSha256`, while `discoverMorphs` expects the sealed production hash. This was a test harness issue, not evidence of malformed morph targets. The diagnostic harness now retains the original canonical AU contract and substitutes candidate bytes **only after the real production handler succeeds**. Production source/hash validation is unchanged. These tests verify candidate parsing/rendering/FACS compatibility, **not trusted production installation**. A future accepted replacement must be installed through the normal asset/hash update path.

| Check                                                           | Result                                 |
| --------------------------------------------------------------- | -------------------------------------- |
| Desktop renderer suite, installed baseline asset                | 147 files, 1,775 tests passed; 62.52 s |
| Desktop typecheck                                               | Passed, `tsc --noEmit`                 |
| Existing actual-GLB runtime suite redirected to final candidate | 50/50 tests passed; 3.91 s total       |
| r3 Electron capture                                             | 11 states × 4 views = 44 screenshots   |
| r4 MASK 0.35 diagnostic capture                                 | 11 states × 4 views = 44 screenshots   |
| Hair alpha comparison                                           | 4 settings × 4 views = 16 screenshots  |
| Final r4 MASK 0.05 candidate capture                            | 11 states × 4 views = 44 screenshots   |
| Durable capture script check                                    | AU43 × 4 views = 4 screenshots         |
| Python syntax / Node harness syntax                             | Passed                                 |

The 50-test candidate run reused `facs-runtime-controller.test.ts` in a temporary sibling test file, replacing only the bytes passed to `loadPreviewModel`; the temporary file was removed afterward. Texture decoding in that suite is stubbed, so actual image appearance was checked in Electron. Logs: [renderer](facs-multiview-reconstruction-20261105/multiview-renderer-tests.log), [candidate](facs-multiview-reconstruction-20261105/multiview-candidate-tests.log). Vitest reports an existing duplicate `testTimeout` configuration key; tests still pass. No application package source was changed in this checkpoint.

Final-candidate measured maximum head vertex movement in the app:

| UI input          | Maximum movement |
| ----------------- | ---------------: |
| Neutral / AU12 0% |             0 mm |
| AU12 25%          |         4.368 mm |
| AU12 50%          |         8.735 mm |
| AU12 75%          |        13.103 mm |
| AU12 100%         |        17.471 mm |
| AU4 100%          |         8.364 mm |
| AU26 100%         |        17.857 mm |
| AU43 100%         |        10.044 mm |

These figures demonstrate functioning controls and graded movement; they do not prove anatomically complete FACS reproduction. The source still uses the available joint-baked rig, with 46 combination correctives, including 12 below 0.02 mm and four zero-motion correctives. Full-rig recovery, all-expression visual acceptance, export performance benchmarks and automated fitting are not completed here.

Selected actual-app evidence: [neutral](facs-multiview-reconstruction-20261105/neutral-front-close.png), [brow](facs-multiview-reconstruction-20261105/au4-100-front-close.png), [blink](facs-multiview-reconstruction-20261105/au43-100-front-close.png), [jaw side](facs-multiview-reconstruction-20261105/au26-100-side-close.png).

## Files and reproducibility

Added tools under `scripts/facs/metahuman/`:

- `audit-head-geometry.py`: read-only source/morph/brow audit.
- `start-multiview-reconstruction.py`: source-pinned local geometry repair, surface-following brows, packed references and raw GLB export.
- `refine-multiview-hair.py`: unpainted face material and limited groom density layers, with FACS-coordinate hashing.
- `register-front-review.py`: front-camera/image registration without mesh changes.
- `capture-candidate-review.mjs`: isolated Electron candidate inspection; explicit candidate directory guard and copied profile.

`sparsify-glb-morphs.py` is an existing tool, reused unchanged. Reference images/manifests and this report/evidence directory are new. No new commit was made.

Run Blender from `D:/blender/blender.exe` with `--background --factory-startup --disable-autoexec --python-exit-code 1`. Each construction script takes its documented positional arguments after `--`; use a fresh output directory. Pipeline order is structural repair → hair pass → sparse GLB export → front registration → candidate capture/audit. The sparse export options for the final candidate are:

```text
--alpha MH_Hair=MASK:0.05,MH_Eyebrows=BLEND,MH_Eyelashes=BLEND,MH_EyeOcclusion=BLEND
```

For capture, use the repo as working directory, set `FACS_REVIEW_GLB` to the primary candidate above, and run:

```powershell
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
node scripts/facs/metahuman/capture-candidate-review.mjs unique-review-label
```

The local prerequisite is the existing copied seed profile `.tmp/m14/electron-runtime/pd`, built desktop artifacts and the Node ABI shim. The harness strips `NODE_OPTIONS` before starting Electron. It does not provision those prerequisites or touch the live profile. Without them, prepare an isolated seed/build first rather than pointing the harness at a live app profile. Raw captures are retained under `.tmp/m14/facs-diagnosis/visual-baseline/<label>`.

## Next reconstruction work and manual checks

Continue from the registered editable model. First resolve the lip surface/contour and mouth-corner seam using the original front and side evidence; do not use more global smoothing or thin the entire lip indiscriminately. Then fit the groom silhouette/flow, face outline, skin and eye materials. Keep comparisons in both Blender and Electron. Preserve the 132-target contract and rerun the candidate runtime suite after geometry changes.

The current live app still displays the original installed model. For a candidate review session, use the isolated review path, then:

1. Open **数据库 → 表情库 → 3D 编辑** and reset the camera/AUs. Compare neutral front and both profiles; look for lip marks, mouth-corner gaps, protruding eyes and black ear patches.
2. Set AU12 to 0/25/50/75/100. Confirm graded movement and that teeth stay inside the mouth at intermediate values.
3. Test AU1/AU4 at 50/100 and AU43 at 100. Inspect eyebrow attachment, brow spikes and eyelid closure from front and oblique views.
4. Test AU26 alone, then AU6 + AU12 + AU26. Check mouth interior and intersections; a working slider is not visual acceptance.
5. Rotate through side/back/top and zoom in/out. Check hair coverage, clipping and transparency changes. Compare to generated views as design guidance, with original-front identity taking priority.
6. Reset again and confirm neutral restoration. Record screenshots and the exact failing AU/intensity if a defect appears.

Do not call this model a 1:1 reconstruction or replace the accepted asset solely because the structural tests pass.
