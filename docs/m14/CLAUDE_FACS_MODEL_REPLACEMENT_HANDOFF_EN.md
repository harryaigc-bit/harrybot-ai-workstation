# Claude Handoff: Replace the FACS System's 3D Head Model

Handoff date: November 4, 2026 (Asia/Taipei). This document is self-contained; the previous chat is not required.

## 1. Assignment

Take over the FACS 3D system in the Hairuibo AI Workstation desktop application and **complete the replacement and integration of its human head model**. The current model has undergone several rounds of geometry, material, and short-hair adjustments. Functional tests pass, but its appearance and realism have not satisfied the user. Further minor edits to the existing scanned head do not, by themselves, constitute a model replacement. Passing automated tests does not constitute visual acceptance.

The deliverable must satisfy both requirements: the replacement must look more natural and closer to the established reference inside the application, and the existing AU, laterality, intensity, eye closure, gaze, mouth, and expression-editing controls must work. A static display model is insufficient.

Confirmed user preferences and boundaries:

- Asian, androgynous appearance; realistic human proportions and materials; natural short black hair like the reference photograph.
- The user previously requested a 1:1 reproduction of the reference, with particular emphasis on mouth shape. This has not been achieved. Do not claim a similarity percentage or a completed 1:1 reproduction without supporting evidence and user acceptance.
- Repeated complaints include unnatural tooth-to-lip spacing, protruding eyes, incorrect mouth shape, and AU adjustments that produce too little movement to create the intended expression.
- The current assignment authorizes model replacement. The earlier request to retain the original scan textures was a rollback instruction after unsuccessful changes. **It does not require the replacement to use the old textures or topology.** Preserve the old assets for rollback; the replacement may use its own matching skin, eyes, teeth, tongue, and hair assets.
- The eventual workflow must support both image expression → FACS editing and FACS expression → image generation. This task establishes the model and control foundation. Automatic image fitting was explicitly deferred for a separate design task; do not claim it has been implemented.
- Preserve the application's original window proportions. Do not automatically maximize the window or change its default dimensions, page zoom, or the user's viewport to improve a demonstration.
- Do not push, merge, or tag. Provide the work, local commits, and a report for the user to review in the application.

## 2. Environment and checkpoint

| Item                               | Value                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| Actual code worktree               | `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026`                                   |
| Branch                             | `integration/m14`                                                                           |
| HEAD at handoff                    | `dd790e1`, documentation commit                                                             |
| Latest model implementation commit | `ff0ed7c0b69314d41747bc8628124676a3c737c8`                                                  |
| v4 implementation commit           | `f1f7ba04a9cc5a39da4397e81fa7f080e150dc38`                                                  |
| Desktop stack                      | Electron + React + Three.js, pnpm workspace                                                 |
| Local Blender                      | `D:/blender/blender.exe`, verified as 5.2.1 LTS in the previous run                         |
| Chat entry working directory       | `C:/Users/MECHREVO/Documents/ChatGPT/workstaion-debug`; this is not the code worktree above |

`git status --short` was empty before the handoff documents were created. Recheck it when taking over and preserve any subsequent user changes. Do not terminate processes using historical PIDs; identify the current windows and processes again.

Blender MCP could not connect during the previous run, so production work used local background Blender scripts. Claude does not need Codex-specific tools: PowerShell, Node, Python, and background Blender can execute the same workflow. A source asset for the replacement has not been selected, and there is no completed replacement model waiting to be installed.

## 3. Inspect these images and records first

All relative paths are relative to the code worktree in Section 2.

1. **Visual target:** `docs/m14/facs-photo-reference/asian-neutral-reference-v1.png`. This is a previously generated photograph of a fictional Asian androgynous adult with short black hair, 1312×1199. It is not a photograph of the user.
2. **Current application, front:** `docs/m14/facs-portrait-v5/runtime-neutral-front-close.png`.
3. **Current application, side:** `docs/m14/facs-portrait-v5/runtime-neutral-side-close.png`.
4. **Remaining oral geometry issues:** `docs/m14/facs-portrait-v5/runtime-au26-100-front-close.png`.
5. **Current eye closure and smile:** `runtime-au43-100-front-close.png` and `runtime-au12-100-front-close.png` in the same directory.
6. **Latest full report:** `docs/m14/M14_FACS_PORTRAIT_V5_REPORT.md`.
7. **Previous diagnosis and repairs:** `docs/m14/M14_FACS_REFERENCE_V4_REPORT.md`.
8. **Earlier manual repairs and scan-texture restoration:** `docs/m14/M14_FACS_MANUAL_REPAIR_REPORT.md` and `docs/m14/M14_FACS_SOURCE_TEXTURE_CALIBRATION_REPORT.md`.

Actually inspect the reference and application images before choosing an asset strategy. The current model retains recognizable skin, orbital, nasal, and lip characteristics from the original scan. The mouth remains unnatural when fully open, hair strands show aliasing at high magnification, and no independent frame-rate benchmark has been run. The previously generated `asian-neutral-albedo-v1.png` belongs to a rejected approach. **It is not an accepted replacement texture.** Do not install it by mistake.

## 4. Current assets, editable projects, and rollback points

The application currently reads these repository files:

```text
apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb
apps/desktop/resources/facs-head/correctives.json
```

Verified v5 values:

| Item                         | Value                                                              |
| ---------------------------- | ------------------------------------------------------------------ |
| GLB size                     | 62,892,564 bytes                                                   |
| GLB SHA-256                  | `7dad26838a005d9f79465adc3a0e87c095f5f8d916cdfa17ecce356969f84798` |
| `correctives.json` SHA-256   | `1b4f102b69645b2b86a53c00fc0c143564db169b607649dc7bc284f284478700` |
| Editable v5 `.blend` SHA-256 | `b1a8a0752ccb4577ecb58e3da848086dbbf9957c25b6f6de3464fd143928bd6c` |

Local editable projects:

| Purpose                                   | Path                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Current v5 with short hair                | `D:/hairuibo-3d-assets/facs-head/short-hair-v5/20261104-r4/CF01_ShortHair_v5.blend`      |
| v5 GLB identical to the application asset | `D:/hairuibo-3d-assets/facs-head/short-hair-v5/20261104-r4/CF01_ShortHair_v5.glb`        |
| Current v5 without hair                   | `D:/hairuibo-3d-assets/facs-head/portrait-v5/20261104/CF01_Portrait_v5.blend`            |
| v4 project                                | `D:/hairuibo-3d-assets/facs-head/reference-v4/20261104-r2/CF01_Reference_v4.blend`       |
| v3 original-texture baseline              | `D:/hairuibo-3d-assets/facs-head/source-texture-v3/20261104/CF01_SourceTexture_v3.blend` |
| Retained original project                 | `D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD.blend`                    |
| Retained original GLB                     | `D:/hairuibo-3d-assets/facs-head/production/CF01_FACS_ART_HEAD_Production.glb`           |

The `.blend` files are local and are not committed to Git. Copy them as well if moving to another machine. Treat `production` and the versions above as read-only rollback points; put the replacement in a new directory. Do not accidentally use the intermediate r1/r2/r3 candidates under `short-hair-v5`.

Original project SHA: `88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623`. Original GLB SHA: `0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03`. Additional audit data is in `docs/m14/facs-portrait-v5/artifact-verification.json`.

## 5. Integration path: why replacing the GLB alone may fail

The current implementation tightly couples the CF01 model to canonical FACS data. Read the following files before deciding whether to preserve its physical contract or introduce a model adapter.

| File                                                                        | Responsibility and integration concern                                                                                                                |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/main/ipc/model-asset-handler.ts`                          | Starts reads from application resources; the production head is not an arbitrary file selected from a user project                                    |
| `apps/desktop/src/main/ipc/model-asset-reader.ts`                           | Path containment and embedded/relative resource validation; total model plus resources limited to **64 MiB = 67,108,864 bytes** per read              |
| `apps/desktop/src/main/ipc/production-head.ts`                              | Checks GLB and corrective-rule hashes; attaches the FACS runtime contract                                                                             |
| `packages/ipc-contracts/src/facs-runtime.ts`                                | `CF01_PRODUCTION_SHA256` and runtime contract types                                                                                                   |
| `apps/desktop/src/renderer/facs/model-loader.ts`                            | Actual `GLTFLoader`; network and filesystem paths cannot bypass this boundary; owns GPU resources and blob URL lifetimes                              |
| `apps/desktop/src/renderer/facs/facs-morph-manifest.ts`                     | Discovers, validates, and assigns morphs; currently hardcodes 31 AUs, 84 AU morphs, 2 eye-closure morphs, 46 correctives, and 132 targets on the head |
| `apps/desktop/src/renderer/facs/facs-runtime-controller.ts`                 | Single morph writer; laterality, bilateral controls, corrective products, eye pivots, performance controls, and reset                                 |
| `apps/desktop/src/renderer/facs/head-preview-controller.ts`                 | Camera, lights, loading/disposal, and preview interaction; preserve the user's window and controls                                                    |
| `apps/desktop/src/renderer/facs/head-preview-runtime.ts`                    | Three renderer, tone mapping, and related settings                                                                                                    |
| `apps/desktop/src/renderer/facs/authoring/facial-preview-driver.ts`         | Expression-driving boundary between the editor and the model                                                                                          |
| `apps/desktop/src/renderer/facs/authoring/ExpressionAuthoringWorkspace.tsx` | Editor UI and session state                                                                                                                           |
| `packages/database-entry-core/src/canonical-facs/production-dataset.ts`     | Canonical AU definitions and shared eye-closure semantics                                                                                             |
| `apps/desktop/scripts/package-desktop.cjs`                                  | Rechecks GLB and rule hashes during packaging; stale hashes cause packaging failures                                                                  |

At minimum, synchronize the GLB, rule file, GLB hash in IPC contracts, rule hash in main, both hashes in the packager, and the test assertion for the actual asset size. Report the specific failing boundary when diagnosing load failures; do not leave `invalid-model` as the only explanation.

### 5.1 Current morph and eye contract

- There are 31 canonical AUs. The 84 ordinary physical AU morphs use `AU<number>_L`, `AU<number>_R`, and, where supported, `AU<number>_B`.
- Independent physical eye closures are `EyeClose_L` and `EyeClose_R`. AU43, AU45, and AU46 share closure geometry but have different behavioral semantics. AU46 requires one side; illegal bilateral winking must remain rejected.
- `correctives.json` supplies 46 compound correctives, commonly named `CORR_EyeClose_L_AU…` / `CORR_EyeClose_R_AU…`. Their weights are the product of the specified two inputs. They must not become arbitrary user-writable AUs.
- `_B`, simultaneous left/right inputs, and independent unilateral inputs must compose correctly without doubling the same displacement.
- The eyes rotate through `FACS_EyePivot_L` and `FACS_EyePivot_R`. Pivots must be centered on the eyeballs and use consistent axes. Rotating an eyeball whose origin is at the head origin makes it orbit the head.
- `GEO-Teeth-Lower` and `GEO-Tongue` currently have jaw-following morphs that the runtime also writes. Replacing only facial skin morphs while leaving teeth and tongue stationary recreates the mouth-disconnection problem.
- `applyFacialState` also handles lips, jaw, and gaze options from the Expression Information panel. Explicit AUs, including zero intensity and muted AUs, take precedence. Auxiliary descriptions only fill absent AUs and must not rescale their intensity again.
- Current static gaze at full intensity is 25° left/right and 18° up/down. Reset must restore eye rest transforms and all morph weights.

### 5.2 Choosing a replacement integration strategy

The smallest integration change would be a replacement that genuinely implements the existing physical contract. However, **132 is a constraint of the current CF01 implementation, not an artistic requirement the user has imposed on every future model**.

If a candidate uses a different combination of morphs and bones, introduce an explicit model adapter and capability declaration. Preserve canonical AU meaning, laterality, intensity, and saved-expression semantics, and update the relevant validation and tests. Do not simply remove validation or create 132 empty morphs to pretend the model is supported. A viseme set or ARKit blendshape names must not be assumed to constitute complete FACS support. Missing actions require real deformation work or explicit handling of capability differences, with the user's expression-editing needs as the acceptance criterion.

Do not casually rewrite canonical knowledge definitions to fit a head model. Existing database expressions and user projects must remain readable. If a schema change is necessary, validate migration on copies and document compatibility. Never clear the user's expression library to make the replacement work.

## 6. Known pitfalls

1. **Validate materials after actual Three loading.** The gray-white tongue in v4 was not caused by a missing red texture. Occlusion darkened diffuse color while white specular highlights remained too strong. Fixed-camera A/B renders confirmed this; evidence is in `docs/m14/facs-reference-v4/oral-*.png`.
2. Blender previously exported oral occlusion into `COLOR_1`, while Three used `COLOR_0`. The current old-model export uses `export_vertex_color='ACTIVE'`.
3. Blender 5.2 does not export vertex color for material graphs where it recognizes only vertex alpha. The current hairline eventually used a single direct RGBA vertex-color connection for both color and alpha, then passed the actual GLB test. Correct appearance in Blender does not prove correct appearance in the application.
4. The first dense-hair asset exceeded 64 MiB and was rejected by the reader. Do not simply raise the limit without establishing a resource budget and verifying performance.
5. Saving a Blender project with all drivers muted delivers an editable project without working compound correctives. Temporarily mute drivers for diagnostic pose renders if needed, but preserve correct driver states in the delivered `.blend`.
6. After nonlinear identity changes, translating old corrective deltas is not necessarily correct. Preserve compound endpoint relationships. Existing scripts demonstrate compound differences and AU25 left/right repartitioning, but are specific to the old model rather than universal head converters.
7. Restoring scan textures or matching two 2D proportions does not establish Asian identity, human realism, or a 1:1 match from every angle. Inspect front, side, mouth opening, eye closure, and compound expressions in the application.

## 7. Reusable tools and their limits

Version-controlled tools:

- `scripts/facs/compact-cf01-gltf.mjs`: compacts the old model, preserves position accessors, removes tiny normal noise, and reuses old textures from a specified original GLB.
- `scripts/facs/verify-cf01-source-artifact.mjs`: audits old assets, textures, and morphs.
- `scripts/facs/measure-cf01-reference.py`: read-only proportion checks using fixed vertices and manually selected image landmarks on the old head.
- `scripts/facs/refine-cf01-portrait.py`, `add-cf01-short-hair.py`, and other Python files under `scripts/facs/`: recipes used to modify the old model.

**These tools contain old source hashes, image names, vertices, and morph assumptions. They are not directly applicable to an arbitrary replacement.** In particular, `compact-cf01-gltf.mjs` restores old textures; running a replacement through it could mismatch textures and geometry. Build appropriate export and audit entry points for the replacement. Keep the old tools for rollback and comparison.

Visual-check helpers currently live in `.tmp`, outside Git. They are available on the current machine but must not be assumed to exist elsewhere:

```text
.tmp/m14/facs-diagnosis/visual-baseline/capture.mjs
.tmp/m14/facs-diagnosis/visual-baseline/open-source-review.mjs
.tmp/m14/node-sqlite-binding.cjs
.tmp/m14/node-native/build/Release/better_sqlite3.node
```

The first two copy a test profile from `.tmp/m14/electron-runtime/pd`, excluding credentials, caches, and logs. They rewrite project paths in the copied registry and launch a separate Electron instance. `capture.mjs` records real runtime weights and vertex displacement alongside screenshots, then exits only the instance it launched. Inspect the copy source, path assertions, and existing temporary files first. Do not remove isolation assertions merely to make a script run.

Commands reusable on this machine:

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026'
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
# Choose a unique lowercase English label each time to preserve prior evidence.
node .tmp/m14/facs-diagnosis/visual-baseline/capture.mjs claude-new-head-audit
# Use these environment variables for separate targeted checks, then clear them.
$env:FACS_AUDIT_CASES='AU24,AU25,AU26'
node .tmp/m14/facs-diagnosis/visual-baseline/capture.mjs claude-new-head-mouth
Remove-Item Env:FACS_AUDIT_CASES
$env:FACS_AUDIT_METADATA='1'
node .tmp/m14/facs-diagnosis/visual-baseline/capture.mjs claude-new-head-metadata
Remove-Item Env:FACS_AUDIT_METADATA
```

If the replacement changes node names, control entry points, or capabilities, update the capture script accordingly. Missing nodes must not count as success. Move important verification scripts into version control so the final handoff does not depend entirely on `.tmp`.

## 8. Running, testing, and protecting user data

The user may have the main application and several review copies open simultaneously. **Perform replacement experiments, database operations, and automated expression checks on copied profiles. Do not kill all Electron processes or overwrite unsaved state in a window the user is editing.** Do not read, print, or store API keys. This task does not require calls to the existing DeepSeek prompt service.

Normal application launch from the code root:

```powershell
pnpm native:ensure-electron
pnpm --dir apps/desktop exec electron .
```

Normal launch uses the default profile, so use an isolated launcher for automated checks. If the Windows Electron shim fails, resolve the Electron executable using `createRequire` from `apps/desktop/package.json`, then launch through Playwright `_electron.launch` or `Start-Process`. Do not change window proportions while fixing startup.

Use these flags for background Blender:

```powershell
& D:/blender/blender.exe --background --factory-startup --disable-autoexec --python-exit-code 1 --python YOUR_SCRIPT.py -- YOUR_ARGS
```

SQLite ABI mismatches previously caused tests and the running application to interfere with each other. The shared module currently serves Electron ABI 130. The Node test environment used ABI 137 with an isolated module loaded through `.tmp/m14/node-sqlite-binding.cjs`. **Do not rebuild shared native modules globally or switch the shared module to the Node ABI while the user's Electron application is running.** First inspect `node -p process.versions.modules` and the preload file. If versions differ, provide a matching setup instead of blindly loading an old ABI binary.

The following test commands succeeded in the previous run:

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026'
$env:NODE_OPTIONS='--require=D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026/.tmp/m14/node-sqlite-binding.cjs'
$env:PSModulePath='C:\WINDOWS\system32\WindowsPowerShell\v1.0\Modules;C:\Program Files\WindowsPowerShell\Modules;C:\Users\MECHREVO\Documents\WindowsPowerShell\Modules'
pnpm --dir apps/desktop test
pnpm --dir packages/ipc-contracts test
pnpm --dir apps/desktop typecheck
pnpm --dir packages/ipc-contracts typecheck
pnpm --dir apps/desktop build:main
pnpm --dir apps/desktop build:renderer
```

Set `PSModulePath` only for the current test process. It prevents Windows PowerShell 5 child processes from inheriting PowerShell 7 module paths and reporting that `Get-FileHash` is unavailable. This previously caused 12 failures across 5 files unrelated to FACS. The complete suite passed after correcting the process environment; do not misdiagnose this as a replacement-model problem.

If you modify `packages/database-entry-core` or another package, also run its tests and typecheck. The optional `CF01_PRODUCTION_GLB` check in `canonical-facs/cf01-asset-compatibility.test.ts` targets the **original sealed CF01 asset**, its old hash, and accompanying validation file. Do not point it at the replacement and then delete the old checks merely to make it pass. Keep original-source auditing distinct from replacement acceptance.

## 9. Verified baseline for comparison

These results belong to v5 before handoff. Rerun verification after your changes; do not present them as results for the replacement:

| Check                                        | v5 baseline                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Complete desktop suite, including renderer   | 267 files, 2805 tests passed; started November 4, 2026 at 14:57:05, duration 126.99 seconds                                    |
| IPC contracts suite                          | 8 files, 74 tests passed                                                                                                       |
| Typecheck for both modified packages         | Passed                                                                                                                         |
| Actual GLB FACS runtime tests                | 49 passed                                                                                                                      |
| Main and renderer builds                     | Passed; existing large-chunk warning remains                                                                                   |
| Electron visual checks                       | 11 states, 44 screenshots                                                                                                      |
| Additional v4 functional checks              | 23 states, 92 screenshots, including AU24/25/26, auxiliary controls, four gaze directions, and reset; not all were rerun on v5 |
| Full installer build and signing             | Not run                                                                                                                        |
| Independent interaction frame-rate benchmark | Not run                                                                                                                        |

The repository already emits a duplicate `testTimeout` configuration warning. It was not introduced by this work. Test counts do not replace checks of user-data preservation, visual quality, or action semantics.

## 10. Suggested execution order

1. Inspect repository state, the reference and application screenshots listed above, model boundaries, and canonical contracts. Preserve the current GLB, rules, and editable projects, and record rollback commits.
2. Choose a trustworthy, appropriately licensed replacement suitable for realistic facial deformation. Check the editable project, skin and eye materials, teeth and tongue, independent left/right expressions, jaw movement, and export feasibility. Attractive static geometry does not establish FACS compatibility. Before using paid assets or a new paid service, identify the candidate, purpose, and cost. This handoff does not authorize purchases.
3. Produce early candidate comparisons for neutral, side, closed eyes, smile, and open mouth. Evaluate the Asian androgynous appearance and short black hair. Reject unsuitable base heads before investing heavily in rigging. Keep the user informed when reviewable progress exists rather than working silently for long periods.
4. Implement genuine AU/bone adaptation and correctives while preserving data semantics. Verify each action, independent sides, teeth/tongue following, and eye centers before integrating the production read path.
5. Run actual Electron on a copied profile. Compare lips, tooth spacing, eyes, and realism from fixed camera positions. Record asset hashes, screenshots, weights, and displacement. Blender-only renders are insufficient.
6. Synchronize asset validation and packaging, run tests and typecheck for every modified package, and maintain rollback capability. Add regression tests for concrete failures where needed.
7. Open a separate review copy using the original window proportions. Provide an independent report and local commit details for the user's in-app review. Do not push, merge, or tag.

## 11. Acceptance criteria and final deliverables

**Visual acceptance:** Natural neutral front and side views, matching the requested Asian androgynous appearance and short black hair; correct lip contours and closure; plausible teeth and tongue placement; no conspicuously protruding eyes or exposed eyeballs during closure; no obvious tears, intersections, or disconnected parts during smiling, lip pressing, lip parting, jaw opening, and compound expressions. Provide old/new application screenshots for the user's final visual review.

**Functional acceptance:** AU inputs at 0/25/50/75/100 produce continuous, visible changes; unilateral and bilateral behavior composes correctly; AU43/45/46 semantics and laterality remain intact; auxiliary lips, jaw, and gaze controls work with explicit AU precedence; reset restores neutral; saving and reopening existing/new expressions and static/dynamic editing do not regress. Document unsupported actions explicitly rather than using empty bindings to claim support.

**Engineering acceptance:** The actual loader loads the asset without missing textures or morphs, asset size and interaction performance are reasonable, and packaging includes every required resource. Deliver editable source projects, source/license records, export scripts, model mappings, rollback instructions, and old/new screenshots. The model must remain editable; a single non-editable display asset is insufficient.

Write a self-contained final report under `docs/m14/` containing at least: selected model and source; reasons for replacement; mapping/architecture changes; implemented and unsupported capabilities; changed files and local commits; before/after visual and numerical evidence; all test results; checks that could not run and why; exact in-app review steps; editable project and asset paths and hashes.

**Completion means a replacement model that supports expression editing in the application and receives the user's visual acceptance, rather than another cosmetic revision of the old head that only passes tests.**
