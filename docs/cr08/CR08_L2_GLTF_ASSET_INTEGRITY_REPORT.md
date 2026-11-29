# CR-08 L2 — a multi-file glTF is no longer reported as a self-contained package

Executor: Claude Code · Worktree `D:/hairuibo-worktrees/hairuibo-cr08-l2-l3` · Branch `feature/cr08-l2-l3-finalization`

## 1. Identifiers

| Item                                | Value                                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Base (reviewed report HEAD)         | `f12731c3c14e302ff17ef2d80844ede39042dd4d` (original worktree, untouched)                                                        |
| L2 implementation commit            | `e4d4d8e99c94d9c14bce307ffbb2f74786b6790f` (L2 + L3 in one scoped commit)                                                        |
| Final validated candidate           | `baf94dbbd1c5c985e18dfd5875cb633cef82c38b` (contains `e4d4d8e` plus the L3 retention fix; **all L2 evidence below ran on this**) |
| Evidence / report commit            | the child of `baf94db` that adds `docs/cr08/evidence/` and these reports (a document cannot contain the ID of its own commit)    |
| Package format                      | unchanged: `MAP_PACKAGE_SCHEMA_VERSION = '1.1.0'`, 1.0.0 still read-only; no new manifest field                                  |
| Flag `CR08_L2_GLTF_ASSET_INTEGRITY` | **PASS** (evidence: §5, §6; manifest `CR08_FINAL_EVIDENCE_MANIFEST.md`)                                                          |

## 2. The defect (audit limitation L2)

`CR08_FINAL_INTEGRATION_AUDIT.md` §7 recorded: _"a package holding a `.gltf` whose `.bin`/textures are separate assets could report `selfContained = true`"_. `selfContained` described **tracked** dependencies only, so a package could be advertised as portable although its model could not work in another project.

## 3. What changed (smallest complete change)

| Where                                                                        | Change                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/world-map-core/src/package/package-asset-resources.ts` (new, pure) | `findExternalGltfResources(name, mimeType, bytes)` reuses the existing G-05 inspector `inspectMap3DSourceDependencies`. `data:` URIs are embedded content; every other `uri` of a buffer/image (relative path, absolute path, traversal, URL) is **external**. A GLB's own BIN chunk is internal. Unreadable or non-glTF bytes report nothing.                                                            |
| `packages/database/src/services/world-map-export-service.ts`                 | `exportMapWithAssetBytes` checks every verified dependency that is a `.gltf`/`.glb`. If any refers to external files the export **fails closed** with `MAP_EXPORT_ASSET_BYTES_UNAVAILABLE` (`HAIRUIBO_WORLDMAP_E_1314`) and an actionable Chinese message naming the model and its companion files and the way out (single-file `.glb`, `data:` URIs, or export without asset files). Nothing is written. |
| `packages/database/src/services/world-map-import-service.ts`                 | `stage()` derives `completenessIssues` from the **content** (bytes are verified against their SHA-256 first). `plan.selfContained` (1.1.0) = every dependency carries bytes **and** no issue. A manifest that claims `selfContained: true` while the contents contradict it gets a leading line saying so. The claim is never trusted.                                                                    |
| `packages/shared-types/src/map-package.ts`                                   | `MapImportPlan.completenessIssues?: readonly string[]` — additive and optional, present only when non-empty. Legacy 1.0.0 plans keep `selfContained: null` and never have issues.                                                                                                                                                                                                                         |
| `apps/desktop/src/renderer/world-map/ImportExportPanel.tsx`                  | The plan dialog shows a "Not fully self-contained" block listing the issues (`data-testid="import-completeness"`).                                                                                                                                                                                                                                                                                        |

Not changed: package format and contract fields, 1.0.0 behaviour, the refs-only export (it already says `selfContained: false`), model loading, asset system, CR-06c engine, CR-07 contract, DB schemas.

### Behaviour matrix

| Situation                                                                | Export with asset files                  | Export without asset files         | Import plan                                                                                                                |
| ------------------------------------------------------------------------ | ---------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| glTF with only embedded `data:` URIs, bytes verified                     | self-contained package (unchanged)       | not self-contained (unchanged)     | `selfContained = true`, no issues                                                                                          |
| glTF with an external buffer or image                                    | **refused**, message names model + files | works, says **not** self-contained | if such a package exists (foreign/forged): `selfContained = false`, issue lists the companion files; import still possible |
| package that **declares** `selfContained: true` but carries such a glTF  | (cannot be produced by this build)       | —                                  | `selfContained = false`; first issue: "declares itself self-contained, but its contents contradict this"                   |
| package whose dependencies lack bytes                                    | —                                        | —                                  | unchanged: blockers when the project lacks the exact assets; "N asset(s) are not included" when declared self-contained    |
| maps without glTF dependencies (incl. the junk-byte `chair.glb` fixture) | unchanged                                | unchanged                          | unchanged                                                                                                                  |
| genuine 1.0.0 package                                                    | —                                        | —                                  | unchanged: `selfContained = null`, no completeness claim, still imports                                                    |

## 4. Intentionally unsupported (reported, not implemented)

- **Tracking companion files as package dependencies** and any multi-file portable model: not built (brief: no general multi-file glTF tracking, no new asset system). The package fails closed instead.
- **OBJ `.mtl`/textures and FBX** companions: the inspector classifies them, but L2 applies only to glTF/GLB.
- **A damaged or unreadable `.gltf`/`.glb`**: no references can be followed, so it is not flagged (its bytes are still SHA-256 verified).
- **Rejecting** a package whose claim conflicts with its contents: it is **classified** instead (import allowed, warning shown) because the bytes it carries verify; the brief allows either.

## 5. Required regression tests → where they live

| #   | Required case                               | Automated tests (unit / native)                                                                               | Real application (Electron, `cr08-l2l3-e2e.mjs`)                                                                                  |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | glTF with embedded `data:` URIs             | core test "1."; native K "1+5" (exports self-contained, imports `selfContained = true`)                       | L2-03 (export with asset files → self-contained), L2-04 (import: no warning, assets arrive)                                       |
| 2   | external buffer                             | core "2."; native K "2" (error code, names model + `chair.bin` + `.glb`, DB snapshot unchanged)               | L2-01 (UI shows the refusal naming `pyramid.gltf`, `geometry.bin`, `color.png`; **no file written**)                              |
| 3   | external image                              | core "3."; native K "3"                                                                                       | covered by the same fixture (`color.png`)                                                                                         |
| 4   | package missing a referenced companion      | native K "the export WITHOUT asset files … never self-contained", K "6+8", K "7"                              | L2-02 (refs-only export says NOT self-contained), L2-05                                                                           |
| 5   | correctly packaged, verified dependency     | native K "1+5" and "such a classified package imports completely"                                             | L2-03/L2-04                                                                                                                       |
| 6   | existing packages without glTF dependencies | native K "9"; all pre-existing `world-map-package-v11` sections still pass                                    | CR-04 and combined E2E (unchanged, pass)                                                                                          |
| 7   | v1.0.0 import compatibility                 | native K "9" (`selfContained = null`, no issues); pinned legacy fixture suites                                | L2-06 (genuine 1.0.0 fixture imports, no completeness claim) and CR-04 P07                                                        |
| 8   | completeness claim conflicts with contents  | native K "6+8" (declared `true`, contents external → `false`, two issues) and "7" (honest `false`, one issue) | L2-05 (forged package: plan lists the contradiction and `geometry.bin`, `color.png`; Import still offered; Cancel leaves nothing) |

New automated cases: 10 in `packages/world-map-core/src/cr08-package-asset-resources.test.ts`, 9 in section K of `packages/database/src/services/world-map-package-v11.native.test.ts`. UI block covered by 2 panel tests (`ImportExportPanel.package.test.tsx`).

### Evidence classification

| Claim                                                        | How it was verified                                                                                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Fail-closed export with a clear message                      | real UI (L2-01, screenshot `01-l2-export-refused-banner.png`) **and** native test                                                   |
| Embedded glTF is self-contained end to end                   | real UI (L2-03, L2-04) and native tests                                                                                             |
| Contradicting package is classified, never trusted           | real UI with a **forged package file written by the driver and re-signed** (FAULT, `02-l2-forged-plan-dialog.png`) and native tests |
| Detection rules (URI kinds, GLB BIN chunk, unreadable bytes) | unit tests only (core helper)                                                                                                       |
| v1.0.0 compatibility                                         | real UI (L2-06, CR-04 P07) and native tests                                                                                         |

## 6. Validation of this change

All commands ran **sequentially on the committed candidate `baf94db`**; exit codes, totals and SHA-256 per artifact are in `CR08_FINAL_EVIDENCE_MANIFEST.md`.

| Check                                                          | Result                                                                                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm turbo typecheck lint build --force --continue`           | exit 0, 78 / 78 tasks, 0 cached (128 s)                                                                                                    |
| `pnpm exec prettier --check .`                                 | exit 0                                                                                                                                     |
| Focused suites                                                 | world-map-core 426, shared-types 58, ipc-contracts 62, database `world-map` 457, desktop `world-map` 821 — all passed                      |
| Real Electron: CR-06c ×3 / CR-07 / CR-04 / combined / L2-L3 ×2 | all PASS (29 steps ×3 / 20 steps, 150 UI actions / 13, 62 / 16, 88 / 19 steps, 80 UI actions ×2)                                           |
| `pnpm turbo test --force --continue --concurrency=1`           | exit 0, 52 / 52 tasks, 0 cached (941 s); 6426 vitest + 212 node:test = **6638 passed, 0 failed, 0 skipped** (baseline 6565, +73 new cases) |

## 7. Remaining limitations of L2

1. Companion files of a multi-file glTF are still not portable: the user must use a single-file `.glb` or embed `data:` URIs. This is the intended fail-closed outcome, not a feature.
2. OBJ/FBX companions and unreadable glTF are not covered (§4).
3. Classification is advisory in the import dialog; a user may still import a package that is flagged (the model then lacks its companions).
4. All evidence is from one Windows machine; the Electron windows are visible and were not instrumented for physical input during this run (every run passed).
