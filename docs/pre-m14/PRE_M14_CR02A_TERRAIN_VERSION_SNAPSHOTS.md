# Pre-M14 CR-02a — immutable SamplingRecipe and historical Placement snapshots

Status: implemented on branch `feature/pre-m14-cr02a-terrain-version-snapshot` (not promoted). Contract and storage only: no PNG decoder, no mesh, no renderer, no terrain editor, no B14 change.

## What is stored

Two additive child tables, at most one row per TerrainVersion each (`UNIQUE(terrain_version_id)`, foreign keys with `ON DELETE CASCADE`, project and terrain ownership checked by trigger). Migration `pre_m14_world_map_terrain_snapshots` (sorts after `pre_m14_world_map_integration`).

| Table                                  | Holds                                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `t_terrain_version_sampling_recipe`    | canonical recipe JSON, `recipe_id` (SHA-256 of the canonical JSON), `parameters_id` (same hash without the project-local source ids), `recipe_schema_version` |
| `t_terrain_version_placement_snapshot` | the validated Placement as typed columns (east, north, elevation, rotation degrees, scale), `captured_as_default_identity`, `snapshot_hash`                   |

A version without a child row has no historical record. Versions created before CR-02a are never backfilled; "recorded identity" (`captured_as_default_identity = 1`) is different from "no snapshot".

## When records are written

Inside the same transaction that appends a TerrainVersion (`normalizeTerrain`, `renormalizeTerrain`):

- the Placement snapshot is always captured from the live validated Placement (explicit identity when none is stored). A stored placement that no longer validates is not snapshotted; the version is still created and reports its Placement as missing.
- the SamplingRecipe is stored only when the caller passes `samplingRecipe` (authoring parameters). Main completes it from the PINNED heightmap source (asset, exact AssetVersion, SHA-256, size, bit depth, dimensions), validates it, and stores it. An invalid recipe, a source mismatch or any write failure aborts the whole normalization.

No code path creates a recipe or snapshot afterwards.

## Reading

`terrain-get` keeps its meaning. Optional request fields select a view:

- `viewMode` absent or `CURRENT_LIVE`: the live descriptor, unchanged.
- `viewMode: 'HISTORICAL_VERSION'` + `terrainVersionId`: the response additionally carries `historicalView` (`TerrainVersionHistoricalView`) built only from that version's own pins, recipe and Placement snapshot. It never reads the live Placement, the live ElevationMapping or the Asset's current version, and never changes the current version. Availability of the view is not renderer readiness: use `historicalView.readiness`.

Missing or unusable data is reported, not replaced: `HISTORICAL_SNAPSHOT_MISSING`, `SAMPLING_RECIPE_MISSING`, `SOURCE_VERSION_GONE`, `SOURCE_RECORD_MISMATCH`, `HISTORICAL_INTEGRITY_FAILED`.

## Project lifecycle

Clone and project import remap the child rows with the other terrain-version tables (`remapOwnedProjectEntities`). The recipe's `source.assetId` and `source.assetVersionId` are rewritten through the same remap, `recipeId` is recomputed, `parametersId` is preserved. An unresolvable exact source fails the whole clone/import. Backup/restore keeps the rows unchanged. B14 single-map packages do not carry these records (CR-04).

## Immutability boundary

No update or delete API exists in the repository. At database level UPDATE triggers refuse changes to every value column; identifier columns may change (id remapping), and for the recipe `recipe_json` and `recipe_id` may change only together. The database cannot verify that a rewritten pair is consistent: that is enforced by the repository (insert-only) and by re-verifying the hash on every read.
