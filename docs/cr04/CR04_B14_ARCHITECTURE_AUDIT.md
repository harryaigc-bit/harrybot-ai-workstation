# CR-04 B14 — architecture audit (Phase A, performed before any change)

## 1. Git state and baseline

- No CR-04 / B14 worktree or branch existed. B14 was delivered in M08 (`e3b200e` / merge `617df1c`, an ancestor of the CR-07 line). `hairuibo-b11-b18` (`f14cfb1`) is clean and contains no unfinished CR-04 work.
- Baseline: CR-07 final HEAD `e4da673538f568fee47ad50bd76262c32e1b0eba` (clean tree, regression 6467/0 failed).
- New isolated worktree `D:/hairuibo-worktrees/hairuibo-cr04-b14-package`, branch `feature/cr04-b14-worldmap-package-v1.1`, created from that commit. Nothing merged or pushed; the CR-07 worktree and every historical branch are untouched.

## 2. The B14 pipeline as found (1.0.0)

| Stage        | Source                                                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract     | `packages/shared-types/src/map-package.ts` (13 fixed sections, schema `1.0.0`, "importers accept same major, minor ≤ supported", rule "references, never blobs")      |
| Table spec   | `packages/world-map-core/src/package/map-package-spec.ts` (one spec drives export, import, validator, drift test)                                                     |
| Validator    | `.../map-package-validator.ts` (`parseMapPackage`: exact columns, unknown columns/sections rejected, reference integrity, domain rules)                               |
| Export       | `packages/database/src/services/world-map-export-service.ts` (read-only, deterministic, project scoped)                                                               |
| Import       | `.../world-map-import-service.ts` (stage → integrity → plan → decision → one transaction → `foreign_key_check`; overwrite needs a second confirmation + token)        |
| Facade / IPC | `world-map-app-service.ts`, `apps/desktop/src/main/ipc/world-map-handlers.ts` + `world-map-ipc-guard.ts`, preload methods, `renderer/world-map/ImportExportPanel.tsx` |
| Lifecycle    | `packages/asset-core/src/asset-project-lifecycle-contributor.ts` (clone / import / backup / restore remap tables)                                                     |
| Pinned tests | `b14-map-package.test.ts` (27), `map-import-export-b14.test.ts` (69), handler/ipc/preload suites, B18 matrix                                                          |

## 3. Data-flow matrix (before this task, package 1.0.0)

P = preserved, R = remapped to new ids, O = omitted by the format, X = reconstructed/guessed by the importer, D = dropped by the importer.

| Data                                                    | Export                            | Import                                                                | Consequence                                                                            |
| ------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| WorldMap row, regions, areas, relations                 | P                                 | R                                                                     | fine                                                                                   |
| Terrain row (mesh/heightmap JSON, bounds, mapping)      | P                                 | R                                                                     | fine                                                                                   |
| Terrain live Placement (`t_terrain.placement_json`)     | **O** (declared "internal only")  | **X** (identity placement)                                            | a transferred terrain silently moves/rotates/rescales                                  |
| TerrainVersion history (`t_terrain_version`)            | **O**                             | none created                                                          | history lost; **OVERWRITE deletes the old history by FK cascade with no backup of it** |
| Exact pinned AssetVersion per version (`..._source`)    | **O**                             | none                                                                  | asset identity of every historical version lost                                        |
| Immutable SamplingRecipe per version                    | **O**                             | none                                                                  | historical geometry cannot be reconstructed                                            |
| Placement snapshot per version                          | **O**                             | none                                                                  | historical position/rotation/scale lost                                                |
| Terrain source binding (`t_terrain_source`)             | P (asset **id** + hash)           | **D** when the id is not an ACTIVE asset of the target (warning only) | terrain imported without its source; "exact bytes" never checked                       |
| Asset references (`t_asset_reference`)                  | P (asset id)                      | **D** when absent (warning only)                                      | silent loss of backgrounds / reference images                                          |
| Places / routes / waypoints / edit regions & operations | P                                 | R (route distance recomputed)                                         | fine                                                                                   |
| Place → Location link                                   | P (id)                            | **D** when absent (warning)                                           | by design                                                                              |
| **Spatial objects + scene (CR-07)**                     | **O**                             | none                                                                  | **the acknowledged data-loss risk**                                                    |
| **Work association (`t_world_map_work_link`)**          | **O**                             | none (an overwrite keeps the target's)                                | association lost                                                                       |
| Asset identity (SHA-256 of the exact versions)          | only a terrain-source hash        | not used to resolve                                                   | resolution by project-local id: unsafe across projects                                 |
| `replacedBackup` (overwrite)                            | 1.0.0 package of the replaced map | returned in the result                                                | backup omitted everything above: **not lossless**                                      |

## 4. Every place an import can silently discard data (1.0.0)

1. `ImportService.apply` — required external asset reference not ACTIVE in the target → row skipped (terrain source, asset reference); only a warning.
2. `ImportService.apply` — optional location link nulled.
3. `ImportService.removeMapContent` (overwrite) — deletes the terrain, whose FK cascade removes all `t_terrain_version*` rows, with no copy in the backup.
4. `ExportService.selectAll` (rows whose required reference was not exported are dropped; optional ones nulled): by design for soft-deleted parents, kept in 1.1.0 and documented.
5. Export spec `PACKAGE_INTERNAL_ONLY_COLUMNS` — the live Placement is never written.
6. The section list itself — spatial objects, history, work link are not part of the format.
7. Parser nuance (positive finding): the validator **already rejects** unknown content sections and unknown columns, so an older importer fails closed on a newer package; the loss is purely on the export side.

## 5. Decisions

- Additive minor version **1.1.0**, always written; legacy 1.0.0 is read-only and interpreted by its actual contents. See `CR04_B14_PACKAGE_V1_1_SPEC.md`.
- One section spec drives both versions (the 1.1.0 list = the 1.0.0 specs + the added sections; `terrains` gains `placement_json`). No competing serialization format.
- Asset resolution by exact SHA-256 through an injected seam (`PackageAssetPort`), implemented in asset-core on the existing secure services. See `CR04_B14_ASSET_DEPENDENCY_REPORT.md`.
- Explicit work-link resolution (`MapImportWorkLinkResolution`), no new IPC channel; one new write-channel list so the commit is refused in a read-only project.

## 6. Contract changes that legitimately touch a "sealed" B14 rule

- M08 rule "the package holds Asset references, never blobs" is amended **for 1.1.0 only**: asset bytes may be embedded when the user asks for them (`includeAssetBytes`), verified against SHA-256 and size on both sides. 1.0.0 stays refs-only.
- `MAP_PACKAGE_SCHEMA_VERSION` becomes `1.1.0` (the version this build writes); `MAP_PACKAGE_LEGACY_SCHEMA_VERSION = 1.0.0` is new.
- No database migration was needed (the tables already exist: CR-02a, Pre-M14, CR-07). No existing table, column or channel was altered.
