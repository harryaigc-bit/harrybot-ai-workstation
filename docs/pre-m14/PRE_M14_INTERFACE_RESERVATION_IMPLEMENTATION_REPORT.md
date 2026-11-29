# PRE-M14 — Interface Reservation Implementation Report

> **Status note (CR-06c):** the 3D statements below describe this milestone. Since CR-06c Main reports
> `capabilities.view3d: READY`, which means exactly the read-only 3D terrain preview inside the World Map page (DEC-09b).
> `terrainEditing3d` is still `NOT_IMPLEMENTED`; there is no 3D editor. See `PRE_M14_CR06C_VIEW3D_CAPABILITY.md`.

| Item     | Value                                                                                    |
| -------- | ---------------------------------------------------------------------------------------- |
| Branch   | `pre-m14-interface-reservation` (worktree `hairuibo-pre-m14-reservation`)                |
| Base     | `m13-final` = `M13-FINAL-SEALED` → `ab82902`                                             |
| Scope    | Contracts, persistence, services, IPC/preload, migration, tests, docs. **Not M14.**      |
| Audit in | `audit/pre-m14-product-alignment` (`PRE_M14_3D_MAP_INTERFACE_RESERVATION.md`, G-14, R-*) |

This is backend and interface preparation only:

- No UI was changed or added. The existing World Map UI and its 24-method surface are untouched.
- No 3D renderer, WebGL, Three.js, UE5, Blender, mesh processing, terrain editor or FACS work was added.

**The formal 3D World Map is still not implemented.**

## 1. Final flags

Status: **READY for review** (interface reservation). The formal 3D World Map is **not** implemented.

```
PRE_M14_INTERFACE_RESERVATION_PASS=YES
WORLD_MAP_2D_READY=YES                      (existing 2D map unchanged; B13/B14/B16/B18 suites pass; UI untouched)
WORLD_MAP_CONTRACT_READY=YES
WORLD_MAP_3D_CONTRACT_READY=YES             (frames, placement, feature, location transform, renderer load: contracts only)
TERRAIN_SOURCE_CONTRACT_READY=YES
TERRAIN_VERSION_PROTECTION_READY=YES
TERRAIN_SOURCE_VERSION_PROTECTION_READY=YES (real files: replace keeps pinned bytes, overwrite refused, loss/corruption detected)
TERRAIN_IPC_READY=YES                       (9 channels on real services; native IPC test + Electron runtime smoke)
PORTFOLIO_MAP_BINDING_READY=YES             (work = t_story; link / unlink / list; clone + import remap)
RENDERER_INTERFACE_RESERVED=YES
REAL_3D_IMPORT_CONVERSION=NO                (bind / normalize not on IPC; asset IPC import is still the G-05 placeholder)
3D_RENDERER_IMPLEMENTED=NO
3D_TERRAIN_EDITOR_IMPLEMENTED=NO
THREEJS_IMPLEMENTED=NO
3D_ENGINE_IMPLEMENTED=NO
M14_SCOPE_LEAK=NO
M13_HISTORY_CHANGED=NO
GIT_CLEAN=YES                               (after the final commit)
```

## 2. Changed

### 2.1 Contracts (`packages/shared-types/src/world-map-integration.ts`)

| Concept            | Contract                                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coordinate frames  | `WORLD_MAP_COORDINATE_FRAME` (LOGICAL_2D: x = EAST, y = NORTH, z = UP/elevation, meters, right-handed); `TERRAIN_COORDINATE_FRAME` (B07 Y-up: x = EAST, y = UP, z = SOUTH)                                                                              |
| Transform metadata | `TerrainPlacement` {origin x/y/elevation, rotationDegrees about up, scale = map m per terrain m}; contract version `1.0.0`                                                                                                                              |
| Terrain source     | `TerrainSourceProvenance` {terrainSourceId, terrainId, terrainVersionId, assetId, assetVersionId, sourceType, format, fileHash, fileSize, sourceVersion, normalizationVersion, createdAt}; formats `GLB GLTF OBJ FBX STL HEIGHTMAP` (= B06 adapter ids) |
| Terrain version    | `TerrainVersion` {terrainVersionId, versionNumber, normalizationVersion, ID-free sourceFingerprint, canonicalBounds, sources}                                                                                                                           |
| Terrain descriptor | `TerrainIntegrationDescriptor` (metadata only, never mesh data): status, bounds, elevation mapping, placement (+ isDefault), currentVersion, versions, sources                                                                                          |
| Validation         | `TerrainValidationReport` {state NOT_CONFIGURED/READY/ERROR, sourceProtection PINNED/LEGACY_UNPINNED/NO_SOURCES, contentVerified, issues}; codes INVALID_SOURCE / MISSING_ASSET / VERSION_CONFLICT / UNSUPPORTED_STATE, with 12 reasons                 |
| Renderer boundary  | `WorldMapRendererLoad`, `WorldMapRendererCapabilities` (`map2d: READY`; `view3d` and `terrainEditing3d` are the literal type `NOT_IMPLEMENTED`)                                                                                                         |
| Map feature        | `MapFeatureId` = `PlaceId` (B09: Place IS the MapFeature, no new table); `MapFeatureResolution` with `MapFeaturePositionRef` (POINT / UNPLACED) and relations IN_REGION, AT_LOCATION, LOCATION_SCENE, ON_TERRAIN, IN_TERRAIN_REGION, ROUTE_WAYPOINT     |
| Location transform | `LocationMapTransform` with every anchor: Place.location_id (B09) and Location.spatial_area_id (B02). Both are reported; D-1 stays open.                                                                                                                |
| Work ↔ map         | `WorldMapWorkLink`. A Portfolio work IS a `t_story` row (`PortfolioWork extends Pick<Story,'id'\|'projectId'>`), so U-1 is answered by existing code.                                                                                                   |
| Asset side         | `TerrainAssetUsage`: original asset, exact asset version, terrain, terrain version, map                                                                                                                                                                 |

Pure logic (`packages/world-map-core/src/integration/`):

- `terrain-placement.ts`: validation, stored-value parsing, `mapPointToTerrain` / `terrainPointToMap`, bounds → extent.
- `terrain-validation.ts`: `evaluateTerrainIntegration`, `terrainSourceProtection`.

### 2.2 Database

Migration `pre_m14_world_map_integration` (PROJECT scope, appended last; no historical migration rewritten). The only edit to `builtin-migrations.ts` is 3 added lines that register it.

| Object                     | Purpose                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `t_terrain.placement_json` | nullable; NULL = identity placement (legacy maps)                                                                                                            |
| `t_terrain_version`        | immutable versions; UNIQUE(terrain_id, version_number), CHECK ≥ 1; FK terrain/project CASCADE                                                                |
| `t_terrain_version_source` | asset-version pinned provenance per version; UNIQUE(version, asset); CHECK source_type; asset / asset-version are soft references (a purge stays detectable) |
| `t_world_map_work_link`    | UNIQUE(world_map_id) → at most one work per map, many maps per work; FK map / story / project CASCADE                                                        |

Why the sealed schema could not represent these: there was no transform column; `normalization_version` is the algorithm version; and `t_terrain_source` is UNIQUE(terrain_id, source_asset_id) and holds no version. Nothing is backfilled: legacy terrains stay legacy and are reported `LEGACY_UNPINNED`.

New code:

- **Repositories:** `TerrainVersionRepository` and `WorldMapWorkLinkRepository`. `TerrainRepository` gained `findPlacementJson` / `updatePlacementJson`; `TerrainRow` is unchanged.
- **Source pinning** (`terrain-source-pinning.ts`): every normalization pins each source to an AssetVersion.
  - A source whose Asset changed after binding is refused (`TERRAIN_SOURCE_VERSION_CONFLICT`).
  - An Asset without a version row (the M04 import records none) gets its current content recorded as the first version row (`created_by_operation = TERRAIN_SOURCE_PIN`), and `current_version_id` is set. An existing pointer is never changed, and bytes, path and hash are never written.
- **`TerrainNormalizationService`:**
  - version 1 on `normalizeTerrain`;
  - new `renormalizeTerrain` with optimistic `expectedCurrentVersionId` (keeps the terrain id; appends version N+1; older versions untouched);
  - `listTerrainVersions`.
- **`WorldMapIntegrationService`:** the read/bind surface behind the nine channels, plus `getAssetTerrainUsage`. `WorldMapAppService` delegates to it.

### 2.3 Asset Engine (`packages/asset-core`)

- `AssetService.replace` refuses a storage path that is the file of a terrain-pinned asset version. The check ignores separator style, `.` segments and case. Code `ASSET_REPLACE_FAILED`, reason `PINNED_TERRAIN_SOURCE_PATH`. A replace into a new path behaves exactly as before; unpinned assets are unaffected.
- Lifecycle remap: `t_terrain_version` and `t_world_map_work_link` remap through their SQL FKs. `t_terrain_version_source` declares soft references to `t_asset` and `t_asset_version`.

### 2.4 IPC / preload — nine channels

Every channel calls a real service operation; there are no placeholders. All nine share these rules:

- **Permission:** the request must come from an application `BrowserWindow` (`WORLD_MAP_IPC_SENDER_INVALID`, 请求来源无效), name the open project (`WORLD_MAP_NO_ACTIVE_PROJECT` / `WORLD_MAP_CROSS_PROJECT_REFERENCE`), and pass a shape check (`WORLD_MAP_IPC_REQUEST_INVALID`, 请求无效：缺少字段 …).
- **Write channels** are refused while the project is read-only (`WORLD_MAP_READ_ONLY`, 当前项目为只读，无法修改世界地图).
- **Errors** reach the renderer as `WorldMapIpcError` (JSON payload {code, message (Chinese), context}). A foreign id answers NOT_FOUND without revealing the owner.

| Channel (`hairuibo:worldmap:…`) | Preload method                 | Purpose                                         | Input                                   | Output                         | Writes |
| ------------------------------- | ------------------------------ | ----------------------------------------------- | --------------------------------------- | ------------------------------ | ------ |
| `renderer-load`                 | `loadWorldMapRendererView`     | Load: map + frames + terrain + capabilities     | projectId, worldMapId                   | `WorldMapRendererLoad`         | no     |
| `terrain-get`                   | `getWorldMapTerrain`           | Terrain metadata, versions, provenance          | projectId, terrainId                    | `TerrainIntegrationDescriptor` | no     |
| `terrain-validate`              | `validateWorldMapTerrain`      | Validation; re-reads files (size + SHA-256)     | projectId, worldMapId                   | `TerrainValidationReport`      | no     |
| `terrain-placement-set`         | `setWorldMapTerrainPlacement`  | Store / clear (null) the transform              | projectId, terrainId, placement \| null | `TerrainIntegrationDescriptor` | yes    |
| `feature-resolve`               | `resolveWorldMapFeature`       | Selection → canonical entity                    | projectId, featureId                    | `MapFeatureResolution`         | no     |
| `location-transform`            | `getWorldMapLocationTransform` | Location → map / terrain anchors                | projectId, locationId                   | `LocationMapTransform`         | no     |
| `work-link-set`                 | `linkWorldMapToWork`           | Link map → work (idempotent; conflict refused)  | projectId, worldMapId, workId           | `WorldMapWorkLink`             | yes    |
| `work-link-clear`               | `unlinkWorldMapFromWork`       | Remove the link                                 | projectId, worldMapId                   | `{removed}`                    | yes    |
| `list-by-work`                  | `listWorldMapsByWork`          | Maps of a work (no copies; deterministic order) | projectId, workId                       | `{records: WorldMap[]}`        | no     |

Service errors (all Chinese):

| Code                           | Message                                        |
| ------------------------------ | ---------------------------------------------- |
| `WORLD_MAP_NOT_FOUND`          | 世界地图不存在                                 |
| `TERRAIN_NOT_FOUND`            | 地形不存在                                     |
| `MAP_FEATURE_NOT_FOUND`        | 地图要素不存在                                 |
| `LOCATION_NOT_FOUND`           | 场景地点不存在                                 |
| `WORLD_MAP_WORK_NOT_FOUND`     | 作品不存在                                     |
| `WORLD_MAP_WORK_LINK_CONFLICT` | 该地图已关联到其他作品，请先解除关联           |
| `TERRAIN_PLACEMENT_INVALID`    | 地形放置参数无效：原点、旋转或缩放超出允许范围 |

`WORLD_MAP_INTEGRATION_CHANNELS` and `WORLD_MAP_INTEGRATION_WRITE_CHANNELS` are exported from `ipc-contracts`. The renderer `WORLD_MAP_API_METHODS` (24) is unchanged, and a test asserts that the renderer does not bind the nine methods yet.

New error codes are `HAIRUIBO_WORLDMAP_E_1600` to `E_1608`.

### 2.5 Defects found and fixed

| #   | Defect                                                                                                                                                                                                                                           | Found by                                                             | Fix                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Pre-existing B07:** `normalizeTerrain` wrote `t_terrain_source.terrain_id` from the normalizer's id, but `TerrainRepository.create` assigns its own id, so the FK fails with `foreign_keys=ON` (production). The persisting path never worked. | first real-schema test of the service (the audit noted none existed) | sources reference the persisted row id                                                                                                       |
| D2  | Regression: the B14 drift guard requires every spec-table column to be listed; `placement_json` was new                                                                                                                                          | full regression run                                                  | `PACKAGE_INTERNAL_ONLY_COLUMNS = { t_terrain: ['placement_json'] }`, explicitly not exported; drift guard + a new byte-identical export test |
| D3  | Regression: the B18 evidence matrix cited the renamed handler test title                                                                                                                                                                         | full regression run                                                  | reference updated to the real current title (33 channels); the matrix still verifies that the test exists and is enabled                     |
| D4  | `list-by-work` order depended on link timing / random ids (flaky)                                                                                                                                                                                | native IPC test failed once                                          | maps are ordered by sort order, creation, id; stable over 3 repeat runs                                                                      |
| D5  | Sealed M13 test pinned `m13_a02_execution` as the LATEST migration (`ids.at(-1)`), which breaks by construction when any migration is appended                                                                                                   | full regression run 3                                                | exact ordering kept: M13 directly after M11; only `pre_m14_world_map_integration` after M13                                                  |

## 3. Evidence

All logs are under `.tmp/pre-m14-impl/` (gitignored, per M08 rule #8; no Desktop temp files).

### 3.1 Focused suites (final code)

| Suite                                                                                          | Real infrastructure                                                                               | Result              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------- |
| `world-map-core/src/pre-m14-integration.test.ts`                                               | pure                                                                                              | 41/41               |
| `database/.../pre-m14-world-map-integration-migration.native.test.ts`                          | better-sqlite3 + production `MigrationRunner`                                                     | 10/10, exit 0       |
| `asset-core/src/pre-m14-terrain-source-protection.native.test.ts`                              | file-backed DB, real files, real `AssetService`, B06 bind, B07 normalize                          | 7/7, exit 0         |
| `desktop/.../pre-m14-world-map-lifecycle.native.test.ts`                                       | real `ProjectDuplicateService`, `ProjectExportService` → `ProjectImportService`, all contributors | 3/3                 |
| `desktop/.../pre-m14-world-map-integration-ipc.native.test.ts`                                 | real handlers + real `WorldMapAppService` + migrated DB (only `ipcMain` faked)                    | 7/7 (3 repeat runs) |
| `world-map-handlers.test.ts` / `world-map-preload.test.ts` / `ipc-contracts world-map.test.ts` | handler wiring, preload ↔ channel parity                                                          | 57 / 41 / 43 passed |
| B14 (`map-import-export-b14.test.ts`) + B18 matrix                                             | migrated schema                                                                                   | 69 + 59 = 128/128   |
| `world-map-core/src/b14-map-package.test.ts`                                                   | pure                                                                                              | 27/27               |
| `execution-production/tests/repository.test.mjs`                                               | real schema                                                                                       | 5/5                 |

### 3.2 Migration (production runner, native)

| Check                       | Evidence                                                                                                                                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fresh project               | every PROJECT migration applies; `pre_m14_world_map_integration` runs last; FK list and CASCADE verified                                                                                                                                     |
| Upgrade from the M13 schema | M13 set applied, then legacy map / place / asset / terrain / source / edit region seeded, then upgraded. Every row is byte-equal before and after; `placement_json` is NULL; 0 rows backfilled; `foreign_key_check` and `integrity_check` ok |
| Repeated initialization     | second run: 0 applied, all skipped, data unchanged                                                                                                                                                                                           |
| Rollback                    | `down` restores the M13 schema exactly (tables gone, column dropped, legacy rows equal); re-apply works. Also exercised by the project-core session-ledger test, which downgrades the latest migration and reopens a real project            |
| Transaction failure         | a conflicting object makes the last statement fail: no column, no table, no `_migrations` record, data unchanged                                                                                                                             |
| Constraints                 | CHECK / UNIQUE / FK errors; hard-delete cascades; a purged asset leaves a detectable provenance row                                                                                                                                          |
| Historical migrations       | `git diff m13-final -- builtin-migrations.ts`: 3 added lines (import + 2 registrations), no edits                                                                                                                                            |

### 3.3 Asset byte protection (real files)

1. **Pinning:** import → bind → normalize pins version 1. The `t_asset_version` row's `storage_path`, `hash_sha256` and `size_bytes` equal the file on disk (SHA-256 recomputed from the bytes), and the original file is never written.
2. **Replace into a new path:** the old file still exists with the original SHA-256; the pinned row is unchanged; the terrain still reports version 1 and the pinned asset version (no silent switch). Validation is READY with a `VERSION_CONFLICT/ASSET_REPLACED_AFTER_PIN` warning.
3. **Overwrite attempts:** a replace onto the pinned path is refused for `assets/terrain-v1.stl`, `./assets\terrain-v1.stl` and `ASSETS/terrain-v1.stl`. No version row is created, the file hash is unchanged, and unpinned assets keep the M04 behaviour.
4. **Re-normalization:**
   - refused while the binding describes old content (`TERRAIN_SOURCE_VERSION_CONFLICT`);
   - refused with a wrong expected version (`TERRAIN_VERSION_CONFLICT`);
   - after re-binding it creates version 2 with the same terrain id, while version 1 keeps its id, pinned asset version and old hash;
   - `getAssetTerrainUsage` lists both versions.
5. **File loss and corruption:** a deleted file gives `MISSING_ASSET/ASSET_FILE_MISSING`; same-size overwritten bytes and a truncated file both give `INVALID_SOURCE/PINNED_CONTENT_MISMATCH`; restored bytes are clean again. Record-level load reports `contentVerified:false`.
6. **Legacy terrain:** `LEGACY_UNPINNED` + `SOURCE_NOT_PINNED`. After its Asset is replaced: `BOUND_SOURCE_CHANGED` ERROR. It is never reported as protected.
7. **G-05 placeholder record** (`''` mime / 0 size / `''` hash / outside path): bind is refused; 0 version rows and 0 asset-version rows; the user's file is untouched.

### 3.4 Clone / import (real lifecycle services)

| Check                                                                                                                                                          | Clone | Import |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ |
| New ids for terrain, version, asset and asset version; version / source / link rows remapped to the copy's terrain, asset, `current_version_id`, map and story | PASS  | PASS   |
| Placement carried; no source-project id in any Pre-M14 row; `foreign_key_check = []`                                                                           | PASS  | PASS   |
| Copy validates READY / PINNED / `contentVerified` against the copy's own root (bytes copied)                                                                   | PASS  | PASS   |
| Source project rows and source file unchanged                                                                                                                  | PASS  | PASS   |
| Pinned asset in the recycle bin (not cloned): provenance row kept, copy reports `MISSING_ASSET/ASSET_GONE`; source row and file not deleted                    | PASS  | —      |

### 3.5 Coordinate conversion

Numerical round trips to within 1e-9 (relative), map → terrain → map and terrain → map → terrain, covering:

- origin offsets up to ±5e5;
- rotations of 37.5°, −145°, 359.999° and −359.5°;
- scales from 1e-6 to 1e6;
- elevation present and absent.

Axis mapping: east → +x, north → −z, elevation → y. A 90° rotation maps terrain east onto map north. Bounds → extent swaps the spans under 90°.

18 invalid inputs are rejected, including:

- non-invertible scale (0 or negative);
- out-of-range scale or origin;
- NaN / Infinity;
- rotation ±360;
- unknown fields;
- a wrong contract version.

Legacy maps (no stored value) get the identity placement flagged `placementIsDefault`. Corrupt stored values are reported, never replaced. Setting a placement leaves `t_place.position_json` (2D) unchanged.

### 3.6 Portfolio / Scene

- Work = `t_story`.
- Two maps link to one work. `t_world_map` row count is unchanged (no copies).
- Re-linking the same work is idempotent; linking to another work is refused (`WORLD_MAP_WORK_LINK_CONFLICT`).
- A foreign story or map answers NOT_FOUND.
- A soft-deleted story hides `workId` and makes `list-by-work` NOT_FOUND (the link is kept for restore).
- Hard deletes cascade.

Feature resolution returns Place → Region, Location (name), Scene (`t_story_scene.location_id`) and Terrain. Location transform returns both the Place and the SpatialArea anchors.

The Global Scene Library copy channels are untouched (B15 tests pass).

### 3.7 Full forced regression

Command: `npx turbo run build typecheck lint test --force --concurrency=1`

| Run           | Result                                     | Cause                                                                                                                                                                                                                               | Action                                                                                                               |
| ------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 0 (earlier)   | exit 1 at 188s                             | B14 drift guard (`placement_json`) and B18 evidence title. Genuine.                                                                                                                                                                 | D2, D3 fixed                                                                                                         |
| 1             | exit 1 at 667s                             | `prompt-engine/src/model-selection.test.ts` timed out at 8.4s against a 5s limit. The package is untouched by this branch (empty diff); the test passes alone in 360ms, and M13 runs took 515ms and 634ms. Transient machine stall. | no code change; log kept as `full-regression-run1-transient-timeout.log`                                             |
| 2             | exit 1 at 757s                             | `prompt-workspace` A13 e2e: `ENOENT .tmp/m09/artifacts/a13-e2e-proof.json`. The sealed test writes into a directory it never creates; it exists in older worktrees but not in this fresh one. Environment only.                     | created the ignored `.tmp/m09…m13/artifacts` directories; no code change; log `…-run2-missing-tmp-artifacts-dir.log` |
| 3             | exit 1 at 1228s                            | `execution-production/tests/repository.test.mjs` pinned `m13_a02_execution` as `ids.at(-1)` (the latest migration). Genuine, caused by appending a migration.                                                                       | D5 below; log `…-run3-m13-latest-migration-assert.log`                                                               |
| **4 (final)** | **104/104 tasks, 0 cached, exit 0, 1251s** | —                                                                                                                                                                                                                                   | `.tmp/pre-m14-impl/full-regression.log`                                                                              |

**D5:** the M13 test's intent is "appends after M11 without touching history". It now asserts that `m13_a02_execution` directly follows `m11_a07_workflow` and that the only migration after it is exactly `pre_m14_world_map_integration`. That is still exact: any other insertion or reordering fails.

Per-package comparison with the M13 A09 final regression (5396 passed). The A09 log contains desktop's run twice, so the official A09 artifact figures are used:

| Package                          |  M13 A09 |  Pre-M14 | Failed |       Δ |
| -------------------------------- | -------: | -------: | -----: | ------: |
| `@hairuibo/asset-core`           |      231 |      238 |      0 |      +7 |
| `@hairuibo/blocking-preview`     |       43 |       43 |      0 |       0 |
| `@hairuibo/character-core`       |      133 |      133 |      0 |       0 |
| `@hairuibo/database`             |     1322 |     1333 |      0 |     +11 |
| `@hairuibo/database-entry-core`  |     1095 |     1095 |      0 |       0 |
| `@hairuibo/desktop`              |      563 |      600 |      0 |     +37 |
| `@hairuibo/error-codes`          |        9 |        9 |      0 |       0 |
| `@hairuibo/execution-domain`     |       23 |       23 |      0 |       0 |
| `@hairuibo/execution-production` |       25 |       25 |      0 |       0 |
| `@hairuibo/ipc-contracts`        |       42 |       43 |      0 |      +1 |
| `@hairuibo/location-core`        |      103 |      103 |      0 |       0 |
| `@hairuibo/logger`               |        9 |        9 |      0 |       0 |
| `@hairuibo/portfolio-domain`     |       23 |       23 |      0 |       0 |
| `@hairuibo/portfolio-production` |       83 |       83 |      0 |       0 |
| `@hairuibo/project-core`         |      243 |      243 |      0 |       0 |
| `@hairuibo/prompt-domain`        |       14 |       14 |      0 |       0 |
| `@hairuibo/prompt-engine`        |      104 |      104 |      0 |       0 |
| `@hairuibo/prompt-workspace`     |       18 |       18 |      0 |       0 |
| `@hairuibo/screenplay-engine`    |      563 |      563 |      0 |       0 |
| `@hairuibo/server`               |        5 |        5 |      0 |       0 |
| `@hairuibo/shared-types`         |       39 |       39 |      0 |       0 |
| `@hairuibo/story-engine`         |      261 |      261 |      0 |       0 |
| `@hairuibo/ui`                   |        1 |        1 |      0 |       0 |
| `@hairuibo/workflow-domain`      |       39 |       39 |      0 |       0 |
| `@hairuibo/workflow-production`  |       56 |       56 |      0 |       0 |
| `@hairuibo/world-map-core`       |      349 |      391 |      0 |     +42 |
| **Total**                        | **5396** | **5494** |  **0** | **+98** |

No package is below baseline. Lint warnings: 0. `prettier --check` is clean (the repository pre-commit hook enforces it).

### 3.8 Electron runtime smoke

Files: `scripts/pre-m14/{prepare-runtime-project.mjs, electron-bootstrap.cjs, runtime-smoke.mjs}`. The run uses the built app (real Main, Preload and sandboxed Renderer, `assertRendererSandbox`), an isolated userData and project under `.tmp/pre-m14-impl/electron-runtime/`, and a project created by the real `ProjectService` with a real pinned terrain. The Electron ABI was provisioned for the run and the Node ABI restored afterwards (exit 0; the native suites pass again).

**Result: PASS.** pageErrors 0, consoleErrors 0, fatal 0. Verified through `window.hairuiboAPI`:

- all nine methods exist;
- renderer-load capabilities: `view3d` / `terrainEditing3d` = NOT_IMPLEMENTED, `terrainData` READY;
- terrain source and version: STL, version 1, pinned asset version;
- validate: READY / PINNED / `contentVerified`;
- the real `BrowserWindow` sender is accepted by the default `isTrustedSender`;
- placement persists across close and reopen;
- feature terrain point and location transform;
- the work link persists across close and reopen;
- invalid request: 请求无效：缺少字段 featureId;
- invalid placement: 地形放置参数无效…;
- not found: 地图要素不存在;
- cross-project: `E_1309`;
- read-only project: writes refused with 当前项目为只读，无法修改世界地图, reads still work;
- the legacy map reports `LEGACY_UNPINNED`;
- the existing `listWorldMaps` still works.

No paid service, ComfyUI or video generation was used. Result file: `.tmp/pre-m14-impl/artifacts/electron-runtime-result.json`.

### 3.9 Historical integrity

| Check                                                                      | Result                                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| M09–M13 seal tags and m09–m13 final tags                                   | tag objects and targets identical before and after (`.tmp/pre-m14-impl/tags-final.txt`); no tag created or moved |
| `integration/m13`                                                          | `ab82902` = `m13-final`, untouched                                                                               |
| Historical migrations                                                      | unchanged (append only)                                                                                          |
| B14 package format                                                         | unchanged; byte-identical export with a stored placement                                                         |
| Director Core / prompt-engine, M11 workflow package, M12 ComfyUI, renderer | 0 files changed versus `m13-final`                                                                               |
| FACS                                                                       | `codex/cf02-facs-production-runtime` is not an ancestor of HEAD                                                  |
| M14                                                                        | no M14 branch, no UI work, no 3D code (the only "WebGL" strings are older comments saying _not_ WebGL)           |

## 4. Not implemented (explicit)

| Capability                                     | Status                                                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 3D renderer / WebGL / Three.js / UE5 / Blender | **NOT IMPLEMENTED.** `view3d = NOT_IMPLEMENTED` is a literal type; no dependency was added.                           |
| Terrain visualization / 3D preview             | **NOT IMPLEMENTED**                                                                                                   |
| Mesh processing / geometry conversion          | **NOT IMPLEMENTED.** Placement converts single points and extents only; no mesh conversion and no elevation sampling. |
| Terrain editing (geometric)                    | **NOT IMPLEMENTED.** `terrainEditing3d = NOT_IMPLEMENTED`; B08 stays declarative.                                     |
| User-facing 3D import (bind / normalize IPC)   | **NOT EXPOSED.** Service level only, see §5.                                                                          |
| Map history editor, GIS, AI map input          | **NOT IMPLEMENTED**                                                                                                   |
| FACS 3D                                        | **NOT MERGED / out of scope**                                                                                         |

## 5. Remaining limitations

1. **G-05 asset import (blocks REAL_3D_IMPORT, not these interfaces).** The asset IPC `IMPORT`/`REPLACE` still records `''` mime, `0` size, `''` hash and the user's original path. An asset created that way cannot be bound or pinned: test G proves it is refused and that nothing is mis-pinned.
   - The nine reserved channels do not depend on it, and bind/normalize are deliberately not exposed over IPC in this phase.
   - A real user file therefore cannot reach a terrain through the UI until G-05 is done. This is a separate approved item, audit order #4.
2. The replace guard compares recorded storage paths. It protects pinned files against an overwrite through `AssetService.replace`. It cannot stop an external process from changing files on disk; that case is detected by `terrain-validate` (`ASSET_FILE_MISSING` / `PINNED_CONTENT_MISMATCH`).
3. `renderer-load` validation is record-level (`contentVerified: false`). File-level verification is the explicit `terrain-validate` call, so a load never hashes up to 256 MiB.
4. **B14 packages carry neither placement nor versions** (sealed format unchanged). An imported map's terrain is legacy (`LEGACY_UNPINNED`, identity placement). A B14 overwrite import hard-deletes the old terrain, and its versions cascade with it.
5. Pre-existing and not in scope: `t_terrain` keeps the B07 `UNIQUE(world_map_id)` index without a `deleted_at` filter, so creating a new terrain after a soft delete or a FAILED normalization still collides. `renormalizeTerrain` keeps the terrain id and is unaffected.
6. The sender, read-only and Chinese-error rules apply to the nine new channels. The 24 B16 channels keep their sealed behaviour.
7. Decisions still open from the audit: D-1 (both Location anchors are reported, unranked) and D-5 (map history).

## 6. M14 readiness

| M14 UI operation                                                                                           | Interface                                            | State                                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Existing 2D map: list / get / create / places / routes / ETA / edit + undo / export / import / Global copy | 24 B16 channels                                      | READY (unchanged)                                                                        |
| Map view header: terrain state, honest 3D badge                                                            | `renderer-load` (capabilities)                       | READY: 3D shows NOT_IMPLEMENTED                                                          |
| Terrain panel: source, version history, provenance                                                         | `terrain-get`                                        | READY (metadata only)                                                                    |
| "Check sources" action                                                                                     | `terrain-validate`                                   | READY (re-reads files)                                                                   |
| Terrain alignment form                                                                                     | `terrain-placement-set`                              | READY (stores the transform; nothing renders it yet)                                     |
| Click / select a feature → side panel                                                                      | `feature-resolve`                                    | READY (2D selection; a future 3D picker resolves to the same ids)                        |
| Scene library / writing desk → "show on map"                                                               | `location-transform`                                 | READY (D-1: both anchors returned)                                                       |
| 作品集 地图 tab, "one work, many maps"                                                                     | `work-link-set` / `work-link-clear` / `list-by-work` | READY                                                                                    |
| Asset library: "used by terrain" warning                                                                   | `WorldMapIntegrationService.getAssetTerrainUsage`    | service only (no channel yet)                                                            |
| Import a 3D model / heightmap as a terrain source                                                          | B06 bind + B07 normalize / renormalize               | **NOT on IPC.** Needs G-05 (real asset import) first, then thin wrappers (audit R-3/R-4) |
| 3D view, 3D picking, mesh / LOD / textures, geometric terrain editing                                      | —                                                    | **FUTURE 3D ENGINE**: separate project (audit R-11/R-12)                                 |
| Map history, AI map input                                                                                  | —                                                    | not implemented (decision D-5 open)                                                      |

## 7. Commit history and changed files

| Commit    | Content                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------- |
| `d94294f` | Implementation: contracts, migration, repositories, pinning, services, IPC/preload, B07 fix, tests, smoke scripts |
| `431fefb` | Regression findings D2–D5 fixed; Electron smoke extended (this is the verified code state)                        |
| (next)    | This report                                                                                                       |

Base `m13-final` (`ab82902`) → `431fefb`: 43 files changed, 5406 insertions(+), 36 deletions(-).

- `A` apps/desktop/src/main/ipc/pre-m14-world-map-integration-ipc.native.test.ts
- `A` apps/desktop/src/main/ipc/pre-m14-world-map-lifecycle.native.test.ts
- `M` apps/desktop/src/main/ipc/project-close-lifecycle.test.ts
- `M` apps/desktop/src/main/ipc/project-session-access.ts
- `M` apps/desktop/src/main/ipc/world-map-handlers.test.ts
- `M` apps/desktop/src/main/ipc/world-map-handlers.ts
- `M` apps/desktop/src/main/ipc/world-map-ipc-guard.ts
- `M` apps/desktop/src/preload/index.ts
- `M` apps/desktop/src/preload/world-map-preload.test.ts
- `M` packages/asset-core/src/asset-project-lifecycle-contributor.ts
- `M` packages/asset-core/src/asset-service.ts
- `A` packages/asset-core/src/pre-m14-terrain-source-protection.native.test.ts
- `M` packages/database/src/index.ts
- `M` packages/database/src/migrations/builtin-migrations.ts
- `A` packages/database/src/migrations/pre-m14-world-map-integration-migration.native.test.ts
- `A` packages/database/src/migrations/pre-m14-world-map-integration-migration.ts
- `M` packages/database/src/repositories/terrain-repository.ts
- `A` packages/database/src/repositories/terrain-version-repository.ts
- `A` packages/database/src/repositories/world-map-work-link-repository.ts
- `M` packages/database/src/services/index.ts
- `M` packages/database/src/services/map-import-export-b14.test.ts
- `M` packages/database/src/services/terrain-normalization-service.ts
- `A` packages/database/src/services/terrain-source-pinning.ts
- `M` packages/database/src/services/world-map-app-service.ts
- `A` packages/database/src/services/world-map-integration-service.ts
- `M` packages/database/src/services/world-map-test-matrix-b18.test.ts
- `M` packages/error-codes/src/error-codes.ts
- `M` packages/execution-production/tests/repository.test.mjs
- `M` packages/ipc-contracts/src/channels.ts
- `M` packages/ipc-contracts/src/index.ts
- `M` packages/ipc-contracts/src/world-map.test.ts
- `M` packages/ipc-contracts/src/world-map.ts
- `M` packages/shared-types/src/index.ts
- `A` packages/shared-types/src/world-map-integration.ts
- `M` packages/world-map-core/src/b14-map-package.test.ts
- `M` packages/world-map-core/src/index.ts
- `A` packages/world-map-core/src/integration/terrain-placement.ts
- `A` packages/world-map-core/src/integration/terrain-validation.ts
- `M` packages/world-map-core/src/package/map-package-spec.ts
- `A` packages/world-map-core/src/pre-m14-integration.test.ts
- `A` scripts/pre-m14/electron-bootstrap.cjs
- `A` scripts/pre-m14/prepare-runtime-project.mjs
- `A` scripts/pre-m14/runtime-smoke.mjs

`.tmp/pre-m14-impl/` holds all logs and artifacts. It is gitignored and not committed.
