# CR-04 B14 — portable World Map package 1.1.0 (specification)

Source of truth in code: `packages/shared-types/src/map-package.ts` (types, versions), `packages/world-map-core/src/package/map-package-spec.ts` (table specs), `.../map-package-validator.ts` (parser), `packages/database/src/services/world-map-{export,import}-service.ts`.

## 1. Versioning

| Rule            | Behaviour                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Written version | **Always `1.1.0`**, for every map (also a map with nothing special) and for the `replacedBackup` of an overwrite. No conditional selection, so asset identity is never lost in a transfer. |
| Read versions   | `1.0.x` (legacy layout) and `1.1.x` (this layout). Same major, minor ≤ 1; the patch is ignored.                                                                                            |
| Interpretation  | By the package's own version only. A `1.0.0` package is never assumed to contain `1.1.0` sections; a `1.1.x` package is never read with the `1.0.0` layout.                                |
| Unsupported     | Another major, or a minor > 1 (e.g. `1.2.0`) → `MAP_IMPORT_SCHEMA_UNSUPPORTED` (1301). Fail-closed.                                                                                        |
| No downgrade    | Nothing in production writes `1.0.0`. A `1.1.0` package relabelled `1.0.0` is rejected (`MAP_IMPORT_INVALID`): its added sections are unknown keys of the legacy layout.                   |
| Old builds      | A `1.0.x`-only build rejects `1.1.0` (minor newer than supported) instead of silently dropping data and accepting a hash that covered it.                                                  |

## 2. Content layout

`content` = `map`, `unit`, the 12 legacy sections, plus (required keys of `1.1.0`, possibly empty arrays; forbidden keys of `1.0.0`):

| Section                    | Table                                  | Columns (besides `id`)                                                                                                                                                                         | Notes                                                                                   |
| -------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `terrains` (extended)      | `t_terrain`                            | legacy columns + **`placement_json`**                                                                                                                                                          | live Placement (nullable)                                                               |
| `terrainVersions`          | `t_terrain_version`                    | `terrain_id, version_number, normalization_version, source_fingerprint, canonical_bounds_json`                                                                                                 | `version_number` unique per terrain, ≥ 1                                                |
| `terrainVersionSources`    | `t_terrain_version_source`             | `terrain_version_id, terrain_id, source_asset_id, asset_version_id, source_version, source_type, source_format, source_hash_sha256, file_size_bytes, normalization_version`                    | the **exact** pinned asset version; SHA-256 must equal its dependency record            |
| `terrainVersionRecipes`    | `t_terrain_version_sampling_recipe`    | `terrain_id, terrain_version_id, recipe_schema_version, recipe_id, parameters_id, recipe_json`                                                                                                 | ≤ 1 per version; ids verified against the content                                       |
| `terrainVersionPlacements` | `t_terrain_version_placement_snapshot` | `terrain_id, terrain_version_id, snapshot_schema_version, contract_version, origin_east, origin_north, origin_elevation, rotation_degrees, scale, captured_as_default_identity, snapshot_hash` | ≤ 1 per version; `snapshot_hash` verified; absent row ≠ recorded identity               |
| `spatialObjects`           | `t_world_map_spatial_object`           | `world_map_id, parent_id, kind, name, pos_x/y/z, rot_yaw/pitch/roll, size_x/y/z, representation_json, asset_id, asset_version_id, sort_order, schema_version`                                  | exported parents-first; identity-by-structure; the scene `revision` is **not** exported |
| `workLinks`                | `t_world_map_work_link`                | `world_map_id, work_id, work_title`                                                                                                                                                            | 0 or 1 row; `work_title` is a descriptive hint only                                     |
| `assetDependencies`        | — (package-level)                      | `asset_id, asset_version_id, sha256, size_bytes, mime_type, asset_type, name, version_number, is_current, bytes_included`                                                                      | one record per **exact** asset version; identity = `sha256`                             |
| `assetBytes`               | — (package-level)                      | `encoding` (`base64`), `data`                                                                                                                                                                  | row id = the dependency id; present iff `bytes_included = 1`                            |

Never exported: `project_id`, timestamps, `deleted_at`, the scene revision, the transport speed profile.

## 3. Optional vs required, dependency records, asset-byte availability

- Required for `1.1.0`: every added section key; per-row exact columns; all internal references resolving; version-specific cross rules (below).
- Optional: any array may be empty; `parent_id`, asset columns of a spatial object, `placement_json`, `work_title` may be `null`.
- Dependency records enumerate every exact asset version referenced by `terrainSources` (by asset id + SHA-256), `terrainVersionSources`, recipes (inside `recipe_json`), `assetReferences` (the asset's **current** version, `is_current = 1`) and `ASSET_MODEL` spatial objects. Every such reference must resolve to a record, SHA-256 must agree, one current version per asset.
- Byte availability: `bytes_included = 1` ⇔ an `assetBytes` row exists whose decoded length equals `size_bytes`. The manifest metadata carries `selfContained`, `assetDependencyCount`, `assetBytesIncludedCount`. **`selfContained` is true only when every dependency carries its bytes** (vacuously true with no dependency). A package exported without bytes is never described as self-contained.

## 4. Validation (stage time, nothing written)

1. JSON, size guard (≤ 256 MiB), package marker, B03 manifest, version compatibility, integrity block shape.
2. Layout by version; exact columns; unique ids; types (`string | finite number | null`); unknown section/column → reject.
3. Reference integrity (every reference resolves inside the package or `map`).
4. Domain rules: legacy rules + version/terrain consistency (child rows belong to the terrain of their version, ≤ 1 recipe/placement per version), hash formats, placement validity, **the shared CR-07 scene rules** (identity, hierarchy, parent kinds, cycles, depth, ranges, transforms, representation; asset columns mirror the model reference), work link ≤ 1, dependency/bytes rules.
5. Integrity (service, with SHA-256): per-section and content hashes; every embedded byte string decoded and checked for **size and SHA-256** (`MAP_IMPORT_ASSET_BYTES_INVALID` 1312); `recipe_id` / `parameters_id` recomputed from the recipe JSON; Placement `snapshot_hash` recomputed.

## 5. ID remapping and identities

Import is import-as-copy: every row gets a new id (the overwritten map keeps its own). Relations are remapped consistently (parent → remapped parent; version → remapped terrain; …).

| Identity                                | Rule                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Asset ids / version ids                 | resolved through the dependency records to the target asset version with the same SHA-256 (see the asset report) |
| `recipe_json` source ids                | rewritten to the target asset / version ids                                                                      |
| `recipe_id`                             | **recomputed** (`computeSamplingRecipeId` of the remapped recipe); never kept                                    |
| `parameters_id`                         | project-independent; **must not change** (import fails with an integrity error if it would)                      |
| Placement `snapshot_hash`               | depends on values only: preserved and re-verified                                                                |
| Spatial `representation_json` model ids | rewritten to the target asset / version ids; asset columns kept in sync                                          |
| Scene row                               | created with revision 1 when objects exist (none otherwise)                                                      |
| Work id                                 | resolved against the target project by explicit rules (§6)                                                       |

## 6. Conflicts and decisions

`IMPORT | RENAME | OVERWRITE | CANCEL` as before (overwrite: second confirmation with single-use token). Additions:

- **Dependencies:** an `UNAVAILABLE` dependency (no exact version here, no bytes, or no asset importer) puts `blockers` in the plan; only `CANCEL` is offered and any other decision is refused with `MAP_IMPORT_DEPENDENCY_UNSATISFIED` (1311).
- **Work link** (`decision.workLink`): required when the package's work is not in the target project, or an OVERWRITE would change the target map's existing link. Modes: `PACKAGE` (the package's work, must exist here), `LINK{workId}`, `NONE`, `KEEP_EXISTING` (overwrite only). Missing but required → `MAP_IMPORT_WORK_LINK_UNRESOLVED` (1313). Unambiguous cases (the same work exists here and nothing existing changes) link automatically and say so in the result. A legacy package has no work association (`plan.workLink = null`) and `workLink` is rejected for it.
- **Overwrite scope:** a `1.1.0` package replaces the target map's whole content including terrain history and the spatial scene (one transaction). A legacy package replaces only what `1.0.0` defines and leaves the scene and the work link untouched.
- **`replacedBackup`:** `null` when nothing was overwritten (absent); on overwrite always a complete `1.1.0` package of what was replaced — also for a map with no history/scene/link (then a package with empty added sections, **not** null). Lossless: it equals a fresh export taken immediately before (tested by canonical content equality) and restores the map (tested).

## 7. Result and plan additions (additive)

Plan: `addedCounts`, `notCarriedByVersion` (legacy: the list of what `1.0.0` does not carry), `dependencies[]`, `selfContained` (`null` for legacy), `blockers[]`, `workLink`. Result: `addedCounts`, `workLink{outcome,workId}`, `dependencies{exactMatches,importedFromPackage}`. Overwrite confirmation: `willReplaceAdded`. Export file: `schemaVersion`, `selfContained`, `assetDependencyCount`, `assetBytesIncludedCount`. IPC: `includeAssetBytes` on export, `workLink` on commit decisions; no new channel.
