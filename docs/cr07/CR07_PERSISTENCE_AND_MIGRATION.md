# CR-07 — persistence and migration report

Migration id: `m13b_cr07_world_map_spatial_objects` (PROJECT scope, additive, reversible `down`).
Files: `packages/database/src/migrations/cr07-world-map-spatial-migration.ts`, `repositories/world-map-spatial-repository.ts`, `services/world-map-spatial-service.ts`, `services/world-map-app-service.ts` (`loadSpatialScene` / `saveSpatialScene`).

## 1. Schema (two new tables, nothing existing changes)

| Table                        | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `t_world_map_spatial_object` | One row per object: identity (`id`, `kind`, `name`), hierarchy (`parent_id`, self FK, `ON DELETE CASCADE`), local rigid transform (`pos_x/y/z`, `rot_yaw/pitch/roll`), size, replaceable representation (`representation_json`), soft asset reference (`asset_id`, `asset_version_id`, set together or both null), `sort_order`, `schema_version`. `CHECK`s: kind set, name length, pitch ±90, size > 0, no self parent. |
| `t_world_map_spatial_scene`  | One row per WorldMap (`world_map_id UNIQUE`): `revision` (optimistic concurrency) and `schema_version`. A map without a row has revision 0 and no objects.                                                                                                                                                                                                                                                               |

Both tables carry `project_id` (FK to `t_project`, cascade) and `world_map_id` (FK to `t_world_map`, cascade). Deleting a project or a map therefore removes its scene; nothing else references these tables.

Separation of concepts (Phase I): semantic identity/hierarchy = `id/kind/name/parent_id`; editable transform = `pos_*/rot_*/size_*`; geometry representation = `representation_json`; asset reference = `asset_*` columns; rendering is not persisted at all.

## 2. Migration ordering and safety

- Ordering is ASCII by id. `m13b_…` sorts after every migration it depends on (`t_project`, `t_world_map`) and before every `pre_m14_*` migration, so the pinned “pre-M14 migrations are applied last” tests stay true without edits.
- The migration only `CREATE`s tables/indexes. It does not touch, rewrite, back-fill or index any existing row, so existing projects, TerrainVersions, places, routes and asset data are byte-for-byte unaffected. `down` drops only the two new tables (the migration is reversible; the rollback tie-break fix `bf7e0f4` already in the base keeps rollback ordering deterministic).
- No destructive step exists; no data conversion is needed (a pre-CR-07 project simply has an empty scene).
- Verified: chain tests (fresh DB and upgrade from the previous head), `MigrationRunner` rollback, native database tests (13), lifecycle tests (below), real Electron reopen (S09).

## 3. Save semantics

- **Whole-scene replace in one transaction** with `expectedRevision` (optimistic). A different current revision is rejected with `WORLD_MAP_SPATIAL_REVISION_CONFLICT` (1621) and nothing changes; success increments the revision by one and returns the saved snapshot (the renderer’s new baseline).
- Order inside the transaction: validate (shared `validateSpatialScene` in Main, never trusting the renderer) → upsert parents first → upsert children → delete rows no longer present (so a re-parented child is never cascade-deleted by its old parent) → bump revision.
- Validation (both in the renderer before sending and in Main): ids, kinds, names, finite numbers and ranges, rigid transforms, sizes, parent-kind rules (FLOOR→BUILDING, ROOM→FLOOR, FURNITURE→ROOM; others at map level), cycle and depth ≤ 4 checks, ≤ 5000 objects, cross-project/map refusal, river path rules, representation rules.
- Asset references: an `ASSET_MODEL` reference must name an asset/version that exists **in the same project** (otherwise `WORLD_MAP_SPATIAL_INVALID` 1620). Verified in S18 (unknown version refused).
- Reads re-validate stored rows; a row that fails validation raises `WORLD_MAP_SPATIAL_INTEGRITY_FAILED` (1622) instead of silently dropping data.
- Read-only project: the save channel is in the write group (`requireWritableProject`), refused with the existing read-only error (1607) — verified in S13 and in the unit tests.

## 4. Cross-project isolation

All queries filter by `project_id` and `world_map_id`; `projectId` of every object must equal the request’s; the IPC registrar enforces the active project/session. Verified by native tests (cross-project reject), real-app S11 (nothing leaks between projects) and S12 (an object carrying another project id is refused).

## 5. Project lifecycle (clone / import / backup / restore)

`packages/asset-core/src/asset-project-lifecycle-contributor.ts` registers both tables in the remap list: `project_id`/`world_map_id`/`parent_id`/`id` are remapped generically (self FK handled by `remapOwnedProjectEntities`), `asset_id`/`asset_version_id` are remapped as soft references and `representation_json` is rewritten by `rewriteSpatialRepresentation` so a cloned/imported project’s models point at the clone’s own assets. An unresolved reference fails the clone instead of leaving a dangling pointer. Backup/restore copy the database verbatim. Test file: `apps/desktop/src/main/ipc/cr07-spatial-lifecycle.native.test.ts` (5 tests: reopen, clone, import, unresolved ref failure, backup/restore).

## 6. Historical terrain versions

TerrainVersion rows, snapshots (CR-02a), recipes and placements are untouched: no column, trigger or foreign key links them to the scene. The live scene is **not** part of any TerrainVersion; no historical scene snapshots exist and none are invented or back-filled. The UI says so in the panel (“它不属于任何历史地形版本”) and in the 3D pane. Verified in S14: version list and current version identical before/after spatial saves, historical selection shows the _current_ draft with the note.

## 7. Versioning

`schema_version` per object and per scene (1). Objects with an unknown schema version are refused by validation (fail closed). Future representation types extend `representation_json` additively (new `type`), future columns extend additively; a representation swap keeps the object row (S18).

## 8. Known limits

- No object-level history/undo across saves; no multi-user merge (conflict = reload from saved scene, user decides).
- A save in flight when the page closes may leave a parked older draft whose revision is stale: it conflicts honestly (1621) instead of overwriting.
- 5000 objects per map, depth 4.
