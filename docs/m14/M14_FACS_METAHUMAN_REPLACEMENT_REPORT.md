# M14 FACS Head Replacement — MetaHuman Candidate A (round 2)

Date: November 4, 2026. Branch `integration/m14` (local commit only; nothing pushed, merged or tagged).
Handoff: `docs/m14/CLAUDE_FACS_MODEL_REPLACEMENT_HANDOFF_EN.md`. Status: **round 2 (likeness rework after Zhang rejected the first in-app head as too ugly) integrated and verified by automated tests and real Electron captures; awaiting Zhang's in-app visual acceptance.** No similarity percentage is claimed.

## 1. Decision and source

- **Why replace:** CF01 v5 (a 3D ScanStore female scan, licence not archived) read as a European adult with spiky hair and drew repeated complaints about mouth shape, tooth/lip spacing, protruding eyes and weak AU motion. Earlier free candidates (MakeHuman, ICT-FaceKit C1/D1/D2, Rain B1, B2, purchased E1) had all been rejected.
- **Chosen source:** Epic MetaHuman (Unreal Engine 5.8.2 MetaHuman Creator), chosen by Zhang on November 4, 2026. Zhang confirms the licence terms on Epic's licence page himself; Epic's rig/texture cloud services ran under his Epic account.
- **Candidate A:** a 50/50 face-model blend of presets Aera and Tuya, fitted to `docs/m14/facs-photo-reference/asian-neutral-reference-v1.png` with Epic's `FitStateToTargetVertices`, driven by Unreal's face tracker contours from the photo (eyelids, lips, philtrum) plus hand-marked brows, nose width, cheek/jaw outline and chin (`scripts/facs/metahuman/unreal/manual_curves.json`). 2D frontal residuals after the fit: feature curves 0.25 px, outline about 2 px (a frontal measure only; the photo does not constrain the profile). Brush Cut hair, Medium Flat eyebrows, light low-redness skin, dark brown irises. Zhang approved candidate A from `docs/m14/facs-metahuman-v1/candidate-a/candidate-a-comparison-sheet.png`.

## 1a. Round 2 — likeness rework (November 4, 2026)

Zhang's verdict on the first in-app head: too ugly; rework it toward the reference photo. An eye-aligned comparison against `asian-neutral-reference-v1.png` (`scripts/facs/metahuman/compose-likeness-sheet.ps1`) showed that most of the gap came from how the head was dressed and shaded in the app, and a smaller part from geometry:

| Area           | First in-app head                                                | Round 2                                                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hair           | sparse Brush Cut cards, bare temples, receding M-shaped hairline | Brush Cut cards over a short crop painted into the face texture under a hairline taken from the photo (straight at ~1.05 IPD above the pupils, temple corners, short sideburns); matte cards                    |
| Brows          | Medium Flat Thick: bushy, arched, glabella hairs                 | Small Flat Thin groom; each card moved onto the photo's brow line (~0.30 IPD above the pupils, 0.18–0.95 IPD from the midline) and seated on the skin in depth only                                             |
| Inner brow     | dark speck at each brow head                                     | a folded triangle fan in the fitted mesh (also visible in Unreal) plus Unreal's custom normals there; relaxed locally and its normals rebuilt (morph displacements unchanged)                                   |
| Eyes           | bright white sclera, staring look                                | shaded off-white sclera, larger and darker iris; MetaHuman's eye-occlusion shell shipped (`GEO-EyeOcclusion`, per-vertex alpha in `COLOR_0`, follows the lid morphs)                                            |
| Eye/lip shape  | fit round 1                                                      | fit round 2: calibrated lid and lip offsets (`unreal/manual_curves.json` `target_offsets`, applied by `unreal/fit_targets.py`); re-rigged joints-only (`unreal/step12_autorig.py`) and all 127 poses recaptured |
| Skin           | pink/red, blotchy, acne-like relief                              | freckles and blotches pulled toward the local colour; tone calibrated on in-app captures (cheek G/R 0.755, B/R 0.64; photo 0.77, 0.66); normal strength 0.35, roughness 0.68                                    |
| Lips, nostrils | saturated lips; jagged black nostril holes                       | muted lips; the mouth-occlusion bake stops below the nose, so the nostrils keep the texture's soft shading                                                                                                      |

Also fixed: the GLB now ships neutral default morph weights (they were all 1; the runtime zeroed them on load), and the mouth occlusion is baked with the mouth wide open (AU27), since a closed-mouth bake made the teeth and tongue black. Unchanged: the face-shape fit beyond the lid and lip offsets, and the runtime contract.

Review sheet: `docs/m14/facs-metahuman-v1/round-2/likeness-sheet-round2.png` (reference | first in-app head | round 2 in app | round 2 over the photo at 50%); expression states in `round-2/app-states-round2.png`, individual captures alongside.

## 2. How the app head is built (reproducible)

| Step                                                                 | Tool          | File                                                    |
| -------------------------------------------------------------------- | ------------- | ------------------------------------------------------- |
| AU → MetaHuman control mapping (31 AUs, L/R/B, eye closure)          | JSON          | `scripts/facs/metahuman/au-control-map.json`            |
| Pose plan: 127 poses for 132 targets (incl. 46 correctives)          | Python        | `scripts/facs/metahuman/build-pose-plan.py`             |
| Capture all 875 facial joints per pose (RigLogic, joints-only rig)   | Unreal Python | `scripts/facs/metahuman/unreal/step9_capture_joints.py` |
| Head FBX, textures, hair/brow cards, groom template head             | Unreal Python | `unreal/step8_*`, `step10*`, `step11_*`                 |
| Bake 132 shape keys by linear blend skinning (numpy)                 | Blender       | `scripts/facs/metahuman/bake-facs-morphs.py`            |
| App parts, eye pivots, materials, eye texture, mouth AO              | Blender       | `scripts/facs/metahuman/build-facs-glb.py`              |
| Hair/brow cards warped to the head, brow morph transfer, scalp tint  | Blender       | `scripts/facs/metahuman/add-hair-cards.py`              |
| Sparse morph accessors, exact split targets, alpha modes, pivot snap | Python        | `scripts/facs/metahuman/sparsify-glb-morphs.py`         |
| Install + sync every hash/size pin                                   | PowerShell    | `scripts/facs/metahuman/install-app-head.ps1`           |
| Review sheets                                                        | PowerShell    | `scripts/facs/compose-head-comparison.ps1`              |
| Eye-aligned likeness sheet against the reference photo               | PowerShell    | `scripts/facs/metahuman/compose-likeness-sheet.ps1`     |

Mapping notes: each AU uses Epic's FACS-based control(s) at 100% (e.g. AU12 = `mouthCornerPull`, AU26 = `jawOpen` 0.6, AU27 = `jawOpen` + `mouthStretch` 0.4, eye closure = `eyeBlink`). AU25/26/27 have no per-side MetaHuman control, so `_B` is posed and `_L/_R` divide the `_B` displacement across the midline with a 1 cm blend (`_L + _R == _B` exactly). Correctives are `pose(A+B) − A − B`; they are non-zero where the rig interacts (eye closure with AU5/6/7) and near zero elsewhere.

Unreal capture gotchas, recorded so they are not rediscovered: re-applying the same animation ignores its position argument (set the playhead, then re-apply); asset rebuilds compress asynchronously; 139 facial joints are never evaluated for this rig and are skinned at rest pose (identity delta, as in Unreal).

## 3. Integration changes (runtime contract unchanged)

The new GLB implements the existing physical contract, so canonical AU data, saved expressions and the runtime controller are unchanged. The legacy file names (`CF01_FACS_ART_HEAD_Production.glb`, `CF01_PRODUCTION_SHA256`) are kept as contract names.

| File                                                                 | Change                                                                                                                                                                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` | Replaced: MetaHuman candidate A round 2, 38,268,704 bytes, SHA-256 `23d13ca8b0a7320f2072918c4b2a81398b4ada265d521a9ef3593f97097663ca` (round 1 `f57dd833…`; CF01 v5 was 62,892,564 bytes, `7dad2683…`) |
| `apps/desktop/resources/facs-head/correctives.json`                  | Same 46 rules; `assetRevision` `metahuman-candidate-a-r2`, new `assetSha256`; SHA-256 `3e174462890a4f2d2ad4ebd62e09215e0e9394d3d2e1cebf03f76330fdcf6eee`                                               |
| `packages/ipc-contracts/src/facs-runtime.ts`                         | `CF01_PRODUCTION_SHA256` updated                                                                                                                                                                       |
| `apps/desktop/src/main/ipc/production-head.ts`                       | Corrective-rule hash updated                                                                                                                                                                           |
| `apps/desktop/scripts/package-desktop.cjs`                           | Both packaged hashes updated                                                                                                                                                                           |
| `apps/desktop/src/main/ipc/production-head.test.ts`                  | Shipped size updated                                                                                                                                                                                   |
| `apps/desktop/src/renderer/facs/facs-morph-manifest.ts`              | Head detection: the one mesh carrying **all 132** targets (previously "has both eye-closure morphs", which lashes and brows now also satisfy). Stricter, not looser.                                   |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.test.ts`     | Asset-specific checks moved to the new parts (see §5)                                                                                                                                                  |

Asset contents (round 2): `Head` (24,414 vertices, all 132 targets), `GEO-Teeth` (teeth, gums and tongue; 9 jaw targets), `GEO-Eyelashes` (31), `GEO-EyeOcclusion` (31; eye shell with per-vertex alpha), `GEO-Eyebrows` (79; Flat Thin, transferred from the brow skin), `GEO-Hair` (Brush Cut cards, no morphs), rigid `GEO-Eye-L/R` under `FACS_EyePivot_L/R` at the exact eyeball centres. Morph targets are sparse (all max 0.02 mm of dropped motion). Textures: face colour/normal 2048 (freckles/blemishes reduced; short hair painted under the cards), teeth 1024, generated eye colour 1024, lash and card coverage atlases. The mouth interior (ray-cast mask) is darkened through `COLOR_0`, the only colour set Three reads (Blender's extra `COLOR_1` on the occlusion shell is promoted to `COLOR_0` by `sparsify-glb-morphs.py`). Total 38.3 MB, inside the 64 MiB reader limit.

## 4. Evidence

Round 2 in-app captures: `.tmp/m14/facs-diagnosis/visual-baseline/claude-mh-r2c-audit` (copies in `docs/m14/facs-metahuman-v1/round-2/`). The motion table below is from round 1; round 2 changes no AU recipe or joint mapping, only the recaptured rig and the parts listed in §1a.

Old/new in the desktop app, same camera and lighting: `docs/m14/facs-metahuman-v1/app-review/old-vs-new-in-app.png` (individual screenshots and the three capture reports are alongside). Candidate approval sheet: `docs/m14/facs-metahuman-v1/candidate-a/`.

Real Electron captures on copied profiles (`.tmp/m14/facs-diagnosis/visual-baseline/capture.mjs`, labels `claude-mh-a-audit2`, `-cases2`, `-metadata2`; 33 states, 132 screenshots, asset hash verified in each report). Maximum vertex motion read back from the runtime:

| State                               | Head                                                           | Followers                |
| ----------------------------------- | -------------------------------------------------------------- | ------------------------ |
| AU12 25 / 50 / 75 / 100 %           | 4.35 / 8.70 / 13.05 / 17.41 mm (continuous)                    | brows 0.07–0.28 mm       |
| AU1 / AU2 / AU4 100 %               | 7.9 / 7.8 / 8.3 mm                                             | brows 7.8 / 7.7 / 8.3 mm |
| AU26 / AU27 100 %                   | 17.8 / 31.1 mm                                                 | teeth 17.9 / 29.3 mm     |
| AU43 / AU45 100 %                   | 10.2 mm                                                        | lashes 15.1 mm           |
| AU9, 15, 17, 18, 20, 22, 24, 25, 28 | 10.5, 8.1, 11.3, 9.6, 14.4, 9.6, 4.7, 7.2, 6.2 mm              | —                        |
| Gaze L/R/U/D, reset                 | no morph motion; pivots rotate; reset returns all weights to 0 |                          |

## 5. Tests (all run on the final asset)

| Check                                    | Result                                     |
| ---------------------------------------- | ------------------------------------------ |
| `pnpm --dir apps/desktop test`           | 267 files, **2806 passed** (round 2 asset) |
| `pnpm --dir packages/ipc-contracts test` | 8 files, 74 passed                         |
| Typecheck desktop + ipc-contracts        | passed                                     |
| `build:main`, `build:renderer`           | passed (existing large-chunk warning)      |
| Actual-GLB FACS runtime tests            | 50 passed (+3 production-head)             |

Test changes: CF01 part names replaced by the new parts; kept substance — hair present without morph bindings, brows follow AU1/2/4, subdued teeth/tongue specular (≤ 0.3) with occlusion in `COLOR_0`, clearcoat eyes, skin colour/normal on one UV set, AU25 `_L + _R == _B` to 1e-6, AU24 not reaching the outer cheek, eye pivots exactly at eyeball centres through gaze/reset, 46 unique correctives, 132 head targets. Removed: the CF01 roughness-map requirement (the new skin uses a constant roughness). The binding count is now 282 (head 132 + teeth 9 + lashes 31 + eye occlusion 31 + brows 79).

Not run: full installer build/signing; an independent frame-rate benchmark; `CF01_PRODUCTION_GLB` original-source audit (that test targets the sealed original CF01 asset, unchanged).

## 6. Known gaps (honest)

- **Likeness (round 2):** closer to the photo than round 1 in hair, brows, eyes, skin tone and lips. Remaining differences: the nose tip is fuller and the nostrils show more, the eyes are slightly rounder, the painted hairline is a clean edge rather than individual hairs, and the forehead and nose read lighter under the app's key light. The profile is unconstrained by the single frontal photo.
- **Rig depth:** joints-only rig. Epic's corrective blendshapes need ≥ 10 GiB free commit memory; this PC has no active page file until Windows is actually restarted (the setting is saved). With it, rerun the full rig and the pipeline above.
- **Visual defects:** reddish line along the lid crease on eye closure; with AU4 a few inner brow hairs lift off the skin; hair cards are alpha-tested (slight edge aliasing); the app's bounds-based framing includes neck/shoulders, so the face sits smaller in the viewport than CF01.
- **Out of scope (unchanged):** image → FACS fitting and FACS → image generation.

## 7. Paths, hashes, rollback

| Item                                   | Path                                                                                                                            | SHA-256                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Shipped GLB (copy)                     | `D:/hairuibo-3d-assets/facs-head/metahuman-v1/20261104-r2/MH_FacsHead_A_hair_sparse.glb`                                        | `23d13ca8…97663ca`                                                 |
| Editable: baked shape keys + armature  | `…/20261104-r2/MH_FacsHead_A_baked.blend`                                                                                       | `6049132911530b678e63a25774203807fabd6fc9309765eab1a15998a7fe9fc7` |
| Editable: app parts, pivots, materials | `…/20261104-r2/MH_FacsHead_A_app.blend`                                                                                         | `2f9eba88bafb8b18e4a0b4b53072a7b8d608ece35984ae5c2a4e1bb7f0ff54dd` |
| Editable: final incl. hair/brows       | `…/20261104-r2/MH_FacsHead_A_hair.blend`                                                                                        | `4dc232d6bde13463e823279170fdc52d208ede7713569dec3810f3e75dda35b8` |
| MetaHuman character (round-2 fit)      | `E:/hairuibo-metahuman/HairuiboFacsHead/Content/FacsHead/MH_FacsHead_A.uasset`                                                  | `9c1352d5…586c40c`                                                 |
| Head FBX / joint capture               | `E:/hairuibo-metahuman/export/candidate-a/head.fbx`, `…/Scripts/data/joints.json`                                               | `c17c17d4…772ac3`, `e9639374…a028f`                                |
| Round 1 (rollback)                     | `…/metahuman-v1/20261104/` (assets), `E:/hairuibo-metahuman/export/candidate-a-r1/` (exports), `…/data/joints_candidate_a.json` | GLB `f57dd833…dbacf`                                               |

Unreal: engine `D:\a\UE_5.8` (5.8.2; the pending 5.8.4 hotfix was not applied); MetaHuman optional content on `E:\UnrealOptional` via a junction; DDC `E:\UnrealDDC`.

**Rollback:** `git revert` the commit, or check out the parent commit's `apps/desktop/resources/facs-head/*`, `facs-runtime.ts`, `production-head.ts`, `package-desktop.cjs` and tests together. CF01 v5 and the original production assets remain unchanged in `D:/hairuibo-3d-assets/facs-head/` (hashes in the handoff §4).

## 8. In-app review steps

1. From the worktree: `pnpm native:ensure-electron`, then `pnpm --dir apps/desktop exec electron .` (default window size; nothing is resized).
2. 数据库 → FACS 系统 → 3D 编辑. The head loads as before (`CF01 正式头部` badge is the legacy contract label).
3. Check neutral front/side, then add AU12, AU26, AU27, AU43, AU1, AU4 at 25/50/75/100, a left-only and right-only AU12, gaze directions in 表情信息, and 重置.
4. Open and save an existing expression from 表情库 to confirm saved expressions still read correctly.
