# PRE-M14 — Terrain Binding Bridge Report

> **Status note (CR-06c):** the 3D statements below describe this milestone. Since CR-06c Main reports
> `capabilities.view3d: READY`, which means exactly the read-only 3D terrain preview inside the World Map page (DEC-09b).
> `terrainEditing3d` is still `NOT_IMPLEMENTED`; there is no 3D editor. See `PRE_M14_CR06C_VIEW3D_CAPABILITY.md`.

| Item   | Value                                                                                                                 |
| ------ | --------------------------------------------------------------------------------------------------------------------- |
| Branch | `pre-m14-terrain-binding-bridge` (worktree `hairuibo-pre-m14-reservation`)                                            |
| Base   | `d31715c` (G-05, which contains the Pre-M14 reservation `9534de9`); ancestry verified back to `ab82902` (`m13-final`) |
| Scope  | Expose the existing terrain source binding path through real, secure IPC / Preload. **No 3D engine, no M14, no UI.**  |

## 1. Readiness flags

Status: **READY for review.**

```
WORLD_MAP_2D_READY=YES                   (2D map unchanged; list / place-list verified in IPC test and Electron run)
WORLD_MAP_3D_CONTRACT_READY=YES          (frames, placement, renderer load, feature / location contracts: contracts only)
REAL_ASSET_IMPORT_READY=YES              (G-05: verified project copies; used as the source of every binding here)
TERRAIN_SOURCE_BINDING_IPC_READY=YES     (5 channels on real services; native IPC suite + Electron runtime + post-run verify)
TERRAIN_VERSION_PROTECTION_READY=YES     (exact AssetVersion pinned; PINNED_OLDER after replace; explicit re-normalize only)
PORTFOLIO_MAP_BINDING_READY=YES          (work = t_story; link / unlink / list-by-work; unchanged)
M14_API_BINDING_READINESS=PARTIAL        (World Map, terrain, assets, Prompt/Portfolio/Workflow/ComfyUI/Generation ready;
                                          remaining gaps listed in PRE_M14_REMAINING_API_GAPS.md: G-01, G-02, G-03, G-06,
                                          G-08, R-6, R-13 + decisions)
3D_RENDERER_IMPLEMENTED=NO
3D_TERRAIN_EDITOR_IMPLEMENTED=NO
REAL_3D_GEOMETRY_CONVERSION=NOT_IMPLEMENTED
```

## 2. Audit: what was exposed vs service-only (before this branch)

| Operation                                                                                  | Before                                                  | Now                                                                          |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Renderer load, terrain read / validate, placement, feature, location transform, work links | 9 IPC channels (Pre-M14 reservation)                    | unchanged (reused)                                                           |
| Terrain version history (current + historical pins)                                        | `terrain-get` (`versions[]`, `sources`)                 | unchanged (reused, no duplicate channel)                                     |
| Inspect a source Asset (B06)                                                               | `WorldMap3DImportService.inspectSource`, service only   | **`source-inspect`**                                                         |
| Bind / unbind a source (B06)                                                               | `bindSource` / `unbindSource`, service only             | **`source-bind`** / **`source-unbind`**                                      |
| List current bindings                                                                      | `listSourceBindings`, service only                      | **`source-list`** (with exact versions, content and pin state)               |
| Normalize / re-normalize (B07 + pinning)                                                   | `normalizeTerrain` / `renormalizeTerrain`, service only | **`terrain-normalize`**                                                      |
| Elevation mapping (R-6), 2D background (R-13)                                              | service only                                            | still service only (listed in the gap report, not part of this binding path) |

## 3. Implementation

### 3.1 `WorldMapTerrainSourceService` (new, `packages/database`)

It composes `WorldMap3DImportService` (B06), `TerrainNormalizationService` (B07, with pinning) and `WorldMapIntegrationService`. It **does not import files**: sources are named by an existing project Asset id (the G-05 pipeline stores them), and no path is accepted.

| Method                                                       | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inspectSource(projectId, assetId)`                          | Read-only. B06 re-reads the file through the project-root-bounded reader and verifies SHA-256 and size against the Asset record. It returns the format, the source type, `content {OK, size, hash}`, the **exact current AssetVersion** (the one a normalization would pin; null for a legacy Asset), the **package report** recorded by G-05, and the B06 warning codes.                                                                           |
| `bindSource(projectId, worldMapId, assetId)`                 | Map must belong to the project; the file is re-read and verified (B06). At most one MODEL and one HEIGHTMAP binding per map.                                                                                                                                                                                                                                                                                                                        |
| `unbindSource(projectId, referenceId)`                       | Removes the binding only. The Asset, the terrain and its pinned versions are untouched.                                                                                                                                                                                                                                                                                                                                                             |
| `listSources(projectId, worldMapId)`                         | Each binding with its bound hash, `boundContentIsCurrent`, the exact current AssetVersion, the current **content** re-read (`OK` / `MISSING` / `CORRUPTED`), the package report, and the **pin state** against the current TerrainVersion (see the next table).                                                                                                                                                                                     |
| `normalize(projectId, worldMapId, expectedCurrentVersionId)` | Every bound file is re-read and verified first (MISSING / CORRUPTED refused, nothing pinned). With no terrain (or a FAILED or PENDING one) it runs a first normalization; `expectedCurrentVersionId` must be absent or null. With a NORMALIZED terrain it re-normalizes into version N+1, and `expectedCurrentVersionId` is **required** (null only for a legacy terrain). The result carries the descriptor and a **content-verified** validation. |

Pin states reported by `listSources`:

| State             | Meaning                                                                             |
| ----------------- | ----------------------------------------------------------------------------------- |
| `PINNED_CURRENT`  | the current TerrainVersion pins the Asset's current version                         |
| `PINNED_OLDER`    | the Asset was replaced; the terrain still pins the old version (never auto-updated) |
| `LEGACY_UNPINNED` | the terrain was normalized before pinning existed                                   |
| `NOT_NORMALIZED`  | the source is not in the current terrain                                            |

Format contract: `GLB, GLTF, OBJ, FBX, STL, HEIGHTMAP` (B06 adapters). Normalization is **metadata only** (units, axis, bounds, counts); no format is claimed convertible to editable geometry.

For GLTF / GLB / OBJ, the package report distinguishes a standalone record from a complete package:

- **`SELF_CONTAINED`:** every reference is embedded or present.
- **`HAS_EXTERNAL_DEPENDENCIES`:** lists each reference as `PRESENT` / `MISSING` / `UNSAFE`.
- **`NOT_INSPECTED`:** FBX.
- **`NOT_RECORDED`:** an Asset imported before G-05.

B06 also reports `EXTERNAL_RESOURCE_UNRESOLVED`.

Errors are HairuiboError with **Simplified Chinese** messages. The B06 / B07 English messages are mapped by code and the original text is kept in `context.detail`. Examples:

| Situation                                | Message                                                               |
| ---------------------------------------- | --------------------------------------------------------------------- |
| unsupported Asset                        | 该素材不是受支持的地形源文件（GLB、GLTF、OBJ、FBX、STL 或高度图 PNG） |
| source missing or unreadable             | 源文件缺失或无法读取                                                  |
| source corrupted                         | 源文件内容与素材记录不一致（可能已损坏）                              |
| same-role source already bound           | 该地图已绑定同类地形源（模型或高度图），请先解除绑定                  |
| Asset replaced after binding             | 源素材在绑定之后已被替换，请重新绑定后再标准化                        |
| re-normalize without the current version | 重新标准化必须提供当前地形版本 expectedCurrentVersionId               |
| stale version                            | 地形版本已变化，请刷新后重试                                          |

### 3.2 Pre-existing defect fixed (reachable now that normalization is exposed)

The B07 `t_terrain` has `UNIQUE(world_map_id)` **without** a `deleted_at` filter. `normalizeTerrain` re-normalized a FAILED terrain by soft-deleting it and inserting a new row, and recorded a failure the same way, so the insert always collided: a user could never retry after a failure. Both paths now update the existing row **in place** (same terrain id). Historical migrations are untouched.

### 3.3 IPC / Preload

Five channels are added to `WORLD_MAP_CHANNELS` and to `WORLD_MAP_INTEGRATION_CHANNELS`. That gives 38 World Map channels: 24 B16 plus 14 Pre-M14.

| Channel (`hairuibo:worldmap:…`) | Preload method                 | Input                                            | Output                       | Writes |
| ------------------------------- | ------------------------------ | ------------------------------------------------ | ---------------------------- | ------ |
| `source-inspect`                | `inspectWorldMapTerrainSource` | projectId, assetId                               | `TerrainSourceInspection`    | no     |
| `source-bind`                   | `bindWorldMapTerrainSource`    | projectId, worldMapId, assetId                   | `TerrainSourceBindingView`   | yes    |
| `source-unbind`                 | `unbindWorldMapTerrainSource`  | projectId, referenceId                           | `{removed}`                  | yes    |
| `source-list`                   | `listWorldMapTerrainSources`   | projectId, worldMapId                            | `WorldMapTerrainSourcesView` | no     |
| `terrain-normalize`             | `normalizeWorldMapTerrain`     | projectId, worldMapId, expectedCurrentVersionId? | `TerrainNormalizeResult`     | yes    |

The same rules apply as for the other integration channels:

1. trusted `BrowserWindow` sender (请求来源无效);
2. request object and open project, with the project id matching (`WORLD_MAP_CROSS_PROJECT_REFERENCE`);
3. writes refused while read-only (当前项目为只读，无法修改世界地图);
4. exact shape checks (请求无效：缺少字段 …; `expectedCurrentVersionId` must be a string or null);
5. map ownership enforced in the service (世界地图不存在);
6. errors carried as `WorldMapIpcError` (JSON {code, Chinese message, context}).

A path given as `assetId` is just an unknown id (素材不存在); no file is touched.

The Renderer `WORLD_MAP_API_METHODS` (24) is unchanged. A test asserts that the Renderer binds none of the 14 integration methods yet (M14 binds them).

### 3.4 Canonical data ownership (verified, unchanged)

- **One World Map system:** the Project owns `t_world_map`. Terrain is a child of its map (`t_terrain.world_map_id`). Bindings are `t_asset_reference` rows targeting the map. TerrainVersion → `t_terrain_version_source.asset_version_id` → the exact `t_asset_version`.
- **Portfolio:** works reference canonical maps through `t_world_map_work_link`; there are no copies.
- **Place / Location / Scene:** `feature-resolve` and `location-transform` read the existing `t_place` / `t_location` / `t_story_scene`. The Global Scene Library links by explicit copy only (B15).
- **No new map store:** no new table in this branch, and no second 3D map database.

## 4. Evidence

All logs and artifacts are in `.tmp/pre-m14-impl/` (gitignored); nothing was written to the Desktop.

### 4.1 Bridge integration suite (real files, production migrations, real handlers and services)

`apps/desktop/src/main/ipc/pre-m14-terrain-binding-ipc.native.test.ts`: **9/9**. Only `ipcMain` is faked. The sources are real external files imported by the G-05 `AssetImportService`.

| Case                     | Verified                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inspect                  | STL: exact version 1 (`IMPORT`), content hash and size equal the file, `SELF_CONTAINED`. GLTF with `mesh.bin` absent: `HAS_EXTERNAL_DEPENDENCIES` [`BUFFER mesh.bin MISSING`] plus `EXTERNAL_RESOURCE_UNRESOLVED`. PDF: unsupported (Chinese). Unknown id: 素材不存在.                                                                                         |
| Bind → normalize         | Binding `NOT_NORMALIZED`. A second same-role bind is refused. `terrain-normalize` creates version 1 pinning the exact import version; validation READY / PINNED / content-verified. `source-list` shows `PINNED_CURRENT` (terrain v1, asset v1). Re-normalize without `expectedCurrentVersionId` is refused.                                                   |
| Exact-version protection | After an Asset replace: `PINNED_OLDER` (pinned asset v1, current v2), `boundContentIsCurrent=false`. Re-normalize refused (源素材在绑定之后已被替换…). Unbind + bind + a stale version is refused. With the right version: `RENORMALIZED` v2 (same terrain id), history [v1 → asset v1, v2 → asset v2], and version-1 bytes still on disk.                     |
| Corrupted / deleted      | List reports `CORRUPTED`, then `MISSING`. Normalize refused (源文件内容已损坏… / 源文件缺失或无法读取，无法标准化). Bind of the corrupted file refused. 0 TerrainVersions written.                                                                                                                                                                             |
| Legacy                   | A pre-pinning terrain reports `LEGACY_UNPINNED` (and validation does too). Nothing is rewritten by list / validate. An explicit re-normalize with `expectedCurrentVersionId: null` pins it as version 1.                                                                                                                                                       |
| FAILED retry (§3.2)      | A forced normalizer failure leaves a FAILED row (validation ERROR). An IPC normalize then gives `NORMALIZED` **with the same terrain id**, and the map still has exactly one terrain row.                                                                                                                                                                      |
| Close / reopen           | New DB connection and session: bindings, content `OK` and `PINNED_CURRENT` are preserved.                                                                                                                                                                                                                                                                      |
| Clone, export → import   | Real `ProjectDuplicateService` / `ProjectExportService` → `ProjectImportService`. In the copy the binding is present with a new asset id, `PINNED_CURRENT` on a **remapped** asset version, content `OK`, and `foreign_key_check` empty.                                                                                                                       |
| Security                 | All 5 channels: untrusted sender refused (请求来源无效) and cross-project refused. A foreign map gives 世界地图不存在. A missing field and a bad `expectedCurrentVersionId` type are refused. A Windows path used as `assetId` is just an unknown id (素材不存在, no file access). Read-only refuses bind / unbind / normalize; inspect and list still answer. |
| 2D regression            | `list` and `place-list` unchanged.                                                                                                                                                                                                                                                                                                                             |

### 4.2 Updated existing suites (all pass)

| Suite                                                                                            | Result                                                                               |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `ipc-contracts world-map.test.ts`                                                                | 8/8 (38 channels; integration 14; write 6)                                           |
| `world-map-handlers.test.ts`                                                                     | 62/62 (38 registered; 14 integration cases for sender / read-only / shape)           |
| `world-map-preload.test.ts`                                                                      | 46/46 (38 methods; preload ↔ channel parity; Renderer binds none of the 14)          |
| `pre-m14-world-map-integration-ipc.native.test.ts`                                               | 7/7 (boundary checks extended to all 14 integration channels)                        |
| `pre-m14-world-map-lifecycle.native.test.ts`, `pre-m14-terrain-source-protection.native.test.ts` | 3/3, 7/7                                                                             |
| B14 + B18 (`map-import-export-b14`, `world-map-test-matrix-b18`)                                 | 69 + 59. The B18 evidence title was updated to the real current title (38 channels). |

### 4.3 Electron runtime smoke: PASS

Scripts: `scripts/pre-m14/bridge-{prepare-runtime,runtime-smoke,verify-runtime}.mjs`; results in `.tmp/pre-m14-impl/artifacts/bridge-*.json`.

- **Setup:** the built app (real Main, Preload, sandboxed Renderer and `BrowserWindow` sender), a `ProjectService`-created project with isolated userData, and real external STL/GLTF files. Only the native dialog's _return value_ is injected.
- **In the app:**
  - `importAsset` (STL), then `inspectWorldMapTerrainSource` (STL, v1, hash equals the external file, `SELF_CONTAINED`);
  - `bindWorldMapTerrainSource` → `NOT_NORMALIZED`;
  - `normalizeWorldMapTerrain` → `NORMALIZED`, READY / PINNED, pinning the import's version;
  - `replaceAsset` → `PINNED_OLDER` (pinned v1, current v2);
  - normalize with v1 → 源素材在绑定之后已被替换，请重新绑定后再标准化;
  - unbind + bind + normalize(v1) → `RENORMALIZED`, versions [1, 2] on the exact asset versions; `getWorldMapTerrain` has 2 versions; validate READY / content-verified;
  - GLTF import → `HAS_EXTERNAL_DEPENDENCIES` [`mesh.bin MISSING`];
  - 2D `listWorldMaps` / `listWorldMapPlaces` and `loadWorldMapRendererView` (view3d NOT_IMPLEMENTED, terrainData READY);
  - read-only: normalize and bind refused (`E_1607`), list still `PINNED_CURRENT`;
  - pageErrors 0, consoleErrors 0, fatal 0.
- **Post-run verify** (Node ABI restored): TerrainVersion 1 → asset version 1 and TerrainVersion 2 → asset version 2. Hashes equal the external v1/v2 files, the **files on disk re-hash to the recorded values**, there is exactly 1 MODEL binding, and `foreign_key_check` is empty.

Order note: the Electron run used the code before the final lint fix. That fix only removed three redundant TypeScript type assertions and an unused type import (no runtime change); the full regression ran on the final code.

### 4.4 Full forced regression

`npx turbo run build typecheck lint test --force --concurrency=1` gave **104/104 tasks, 0 cached, exit 0, 1200s; 5536 passed, 0 failed** (log `.tmp/pre-m14-impl/bridge-full-regression.log`). Before it, the lint gate failed once on 3 unnecessary type assertions in the new service; they were fixed before the run.

| Package               |  M13 A09 | G-05 (`d31715c`) |   Bridge | Failed |                                    Δ vs G-05 |
| --------------------- | -------: | ---------------: | -------: | -----: | -------------------------------------------: |
| `@hairuibo/desktop`   |      563 |              606 |      625 |      0 | +19 (9 bridge + 5 handler + 5 preload cases) |
| all other 25 packages |     4833 |             4911 |     4911 |      0 |                                            0 |
| **Total**             | **5396** |         **5517** | **5536** |  **0** |                                      **+19** |

No package is below baseline. Lint warnings: 0. Prettier is clean (the pre-commit hook runs `prettier --check .`).

### 4.5 Historical preservation

| Check                                                                                                                                  | Result                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| M09–M13 seal tags and m09–m13 final tags                                                                                               | identical tag objects and targets (`.tmp/pre-m14-impl/tags-bridge.txt`) |
| `integration/m13`, `pre-m14-interface-reservation`, `pre-m14-g05-asset-import`                                                         | `ab82902`, `9534de9`, `d31715c`: untouched                              |
| Migrations, B14 package spec, asset-core, Director Core / prompt-engine, Portfolio, M11 workflow, M12 ComfyUI, M13 execution, renderer | 0 files changed versus `d31715c`                                        |
| FACS                                                                                                                                   | not merged                                                              |
| M14 / Open Design UI / 3D renderer                                                                                                     | not started                                                             |

## 5. Not implemented

| Item                                                     | Status                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| 3D renderer / Three.js / WebGL / 3D preview              | NOT IMPLEMENTED                                               |
| 3D terrain editor                                        | NOT IMPLEMENTED                                               |
| Geometry conversion (any format → editable terrain mesh) | NOT IMPLEMENTED (normalization is metadata only)              |
| Automatic import of GLTF / OBJ companion files           | not done by design (reported per reference)                   |
| Elevation mapping (R-6) and 2D background (R-13) IPC     | still service-only; listed in `PRE_M14_REMAINING_API_GAPS.md` |

## 6. Remaining limitations

1. No Renderer screen calls the 14 integration methods yet (M14 binds them).
2. The native dialog cannot be driven by automation: the Electron run injects its result, and everything after it is real.
3. `terrain-normalize` on a NORMALIZED terrain requires `expectedCurrentVersionId` by design: an old pin is never moved implicitly.
4. The B07 `UNIQUE(world_map_id)` index still ignores `deleted_at`. The normalize paths no longer depend on it, but a soft-deleted terrain (`deleteTerrain`, not exposed) still blocks creating a new one for that map.
5. The next API batch is described in [PRE_M14_REMAINING_API_GAPS.md](PRE_M14_REMAINING_API_GAPS.md).

## 7. Commits

| Commit    | Content                                                    |
| --------- | ---------------------------------------------------------- |
| `82ed19d` | Terrain binding bridge and tests (the verified code state) |
| (next)    | This report and `PRE_M14_REMAINING_API_GAPS.md`            |

Branch `pre-m14-terrain-binding-bridge`, based on `d31715c`. `d31715c` → `82ed19d`: 21 files changed, 1963 insertions(+), 25 deletions(-).

- `A` apps/desktop/src/main/ipc/pre-m14-terrain-binding-ipc.native.test.ts
- `M` apps/desktop/src/main/ipc/pre-m14-world-map-integration-ipc.native.test.ts
- `M` apps/desktop/src/main/ipc/world-map-handlers.test.ts
- `M` apps/desktop/src/main/ipc/world-map-handlers.ts
- `M` apps/desktop/src/main/ipc/world-map-ipc-guard.ts
- `M` apps/desktop/src/preload/index.ts
- `M` apps/desktop/src/preload/world-map-preload.test.ts
- `M` packages/database/src/index.ts
- `M` packages/database/src/services/index.ts
- `M` packages/database/src/services/terrain-normalization-service.ts
- `M` packages/database/src/services/world-map-app-service.ts
- `A` packages/database/src/services/world-map-terrain-source-service.ts
- `M` packages/database/src/services/world-map-test-matrix-b18.test.ts
- `M` packages/ipc-contracts/src/channels.ts
- `M` packages/ipc-contracts/src/index.ts
- `M` packages/ipc-contracts/src/world-map.test.ts
- `M` packages/ipc-contracts/src/world-map.ts
- `M` packages/shared-types/src/world-map-integration.ts
- `A` scripts/pre-m14/bridge-prepare-runtime.mjs
- `A` scripts/pre-m14/bridge-runtime-smoke.mjs
- `A` scripts/pre-m14/bridge-verify-runtime.mjs
