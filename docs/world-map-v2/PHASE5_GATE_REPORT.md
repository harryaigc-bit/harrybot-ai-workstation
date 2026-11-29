# Phase 5 engineering gate

Branch `codex/worldmap-v2-full`, worktree `D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`.
Implementation commit: `74a8b1f` (full hash in Git). Parent: Phase 4 report `6ccbaf215661393b3c5abb824f6f4a5f34feef03`.

## Delivered interfaces and inventory

`git show --format= --name-only 74a8b1f` is the complete 27-file inventory.
Database APIs and security limits: [README.package.md](../../packages/database/src/world-map-v2/README.package.md).
`native-package.ts` exports retained immutable history as ZIP32 package 2.4.0 by default;
explicit current-only export records history omission. `inspectNativePackage` checks headers,
CRC, SHA256, sizes, schemas, complete references and exact AssetVersion pinning before import.
`importNativePackage` consistently remaps project-local identities, preserves AssetVersion UUIDs,
and imports all revisions in one transaction into a fresh scope. `GlobalTemplateLibrary` creates
independent copies of immutable package content. Root paths come from trusted Main only.

Renderer `scene-export.ts`, `export-clipping.ts`, `export-output.ts` produce actual GLB/glTF/OBJ.
Terrain and paths clip to simple rectangle/polygon regions. Intersecting buildings and descendants
remain whole; warnings disclose extended output bounds. Local coordinates rebase before Float32
geometry allocation; mapping.json records reversible East/Up/-North transforms, layers, IDs and
hierarchy. glTF/GLB preserve named groups and supported materials; embedded dependencies remain
self-contained. OBJ bundles MTL and diffuse PNG textures. Merged output intentionally uses one
basic material; geometry-only is explicit. OBJ multi-material/PBR, animation/skins, arbitrary
application extensions and far-origin global Float32 precision have disclosed limitations.

`portability-panel.ts` wires development controls to a separate trusted capability.
`portability-service/worker/operations.ts` move native operations off Main, report bounded progress,
check shared cancellation and reject stale epochs. `artifact-publisher.ts` validates fixed filenames,
stages/fsyncs/verifies bytes and SHA256, then publishes the completed directory by rename under
`.tmp/full/artifacts/<disposable-profile>/`. Failure/cancellation does not expose a completed output.
No production IPC registration, save integration or real user database is changed.

`world-map-v2-prepare-electron.mjs` provisions a separate ABI130 SQLite binding inside `.tmp/`;
Node ABI137 stays unchanged, allowing native tests and isolated Electron to coexist.

## Actual verification

All commands below run from this worktree; package test commands run in the indicated package.

| Command | Evidence | Exit |
|---|---|---:|
| Desktop: `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d` | 28 files, 457 tests PASS; focused V1 host regressions included | 0 |
| Desktop after coordinate review: `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2/scene-export.test.ts` | 9 tests PASS; one new nonzero-origin LOCAL polygon regression; total desktop coverage now 458 | 0 |
| Database: `node ../../node_modules/vitest/vitest.mjs run src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts` | 11 files, 78 tests PASS, real SQLite/crash/native ZIP tests | 0 |
| `node scripts/world-map-v2-check-build.mjs` | Required project-reference TypeScript build redirected to `.tmp/full/typebuild` | 0 |
| `node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json` | Desktop no-emit typecheck | 0 |
| `node node_modules/eslint/bin/eslint.js apps/desktop/src/main/world-map-v2 apps/desktop/src/preload/world-map-v2-standalone.ts apps/desktop/src/renderer/world-map-v2 packages/database/src/world-map-v2 packages/shared-types/src/world-map-v2-scene.ts` | No warnings/errors after formatting correction; changed coordinate files checked again | 0 |
| Desktop: `node node_modules/vite/bin/vite.js build --config vite.config.world-map-v2.ts` (also `-main.ts`, `-preload.ts`) | Isolated renderer, Main/worker, preload builds | 0 |
| `node scripts/world-map-v2-prepare-electron.mjs` | Separate Electron33.4.11 SQLite binding; no Node binary switch | 0 |
| `node scripts/world-map-v2-phase5-runtime.mjs` | Actual Electron: 8 grouped workflows, no page errors | 0 |

Logs: `.tmp/full/*-5-*.log`. Runtime capture and machine-readable provenance:
`.tmp/evidence/phase5/portable-map-and-export.png`, `results.json`.
Actual native files were independently parsed using GLTFLoader/OBJLoader, including a real
self-contained textured model. Three retained saved revisions survived template copy and file
import into fresh project identities; historical terrain restored exactly. Worker cancellation was
exercised while Main remained responsive. Output bytes, paths and hashes are recorded.

Earlier failures were diagnosed: jsdom/Node AbortSignal realm mismatch in the glTF loader test;
invalid far-origin fixture exceeded the existing coordinate guard; LOCAL clipping originally mixed
coordinate frames. All were corrected without weakening assertions. Source checks passed again.

## Status and limits

`WMV2_PHASE5_EDITABLE_PACKAGE=PASS`

`WMV2_PHASE5_GLOBAL_LIBRARY=PASS`

`WMV2_PHASE5_GLB_GLTF_OBJ=PASS` for the documented static geometry/material subset.

Native cancellation checks operate at bounded chunk/revision boundaries. A completed commit or
publication is not undone by a later cancel. Windows directory fsync remains unavailable; files
are fsynced. Full provider/production UI, cloud libraries and arbitrary texture feature parity are
outside this gate. Export performance has not been benchmarked at this checkpoint.

Protected refs and worktrees remain unchanged from Phase 4; no merge, push, rebase, production
database migration, FACS or Director Core change. Continue automatically to Phase 6 and final audit.
