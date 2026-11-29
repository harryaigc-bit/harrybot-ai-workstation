# CR-07 — CR-04 / B14 portable package interoperability assessment

Status: **audit and design only. B14 is NOT changed and NOT implemented here. WorldMap is NOT declared fully complete** (see §6).

## 1. What the sealed CR-04 / B14 contract is

- `packages/shared-types/src/map-package.ts`: format `hairuibo.world-map-package`, schema `1.0.0`; importers accept the same major and a minor ≤ their own (`checkMapPackageSchemaVersion` in `packages/world-map-core/src/package/map-package-validator.ts`).
- Content = `map` + `unit` + a **fixed section list** `MAP_PACKAGE_SECTIONS`: `regions, spatialAreas, spatialRelations, terrains, terrainSources, terrainEditRegions, terrainEditOperations, terrainRegionSemantics, places, routes, waypoints, assetReferences`.
- Each section is an array of rows with exactly the specified columns (unknown columns are validation errors); `integrity.contentHash` is the SHA-256 of the canonical JSON of the whole `content`; ids inside a package are package-local and remapped on import; assets are references only (`assetReferences`), never content; import produces warnings (`ASSET_NOT_AVAILABLE`, `LOCATION_NOT_AVAILABLE`) and a conflict plan (`NAME`/`ID`).
- Exporter/importer: `packages/database/src/services/world-map-export-service.ts` / `world-map-import-service.ts`; tests `b14-map-package.test.ts`, `map-import-export-b14.test.ts`.

## 2. Does CR-07 conflict with any sealed CR-04 contract?

**No.** CR-07 adds two new tables and never edits a table, column, section, hash rule or schema version that B14 owns. The 1.0.0 export code does not read the new tables, so no sealed behaviour changes and no schema work had to stop. (Verified by the unchanged B14 suites passing in the regression run.)

## 3. Current behaviour (the honest gap)

A map exported by the current build **does not contain its spatial objects**: they are silently absent from the package (export is lossy for this data), and importing a package creates a map with an empty scene. A project backup/clone/import at the _project_ level does carry them (§5 of the persistence report); only the _map package_ is affected. This is recorded as an open limitation, not hidden.

## 4. How spatial objects should be exported/imported (design for the authorized B14 follow-up)

1. **New optional section `spatialObjects`, schema bump to `1.1.0`** (minor). Reasoning: a 1.0.x importer, per the sealed rule “minor ≤ supported”, **refuses** a 1.1.0 package (fail-closed) instead of silently dropping the objects and then accepting a hash that covers data it ignored. Same-major 1.1 importers read it; a 1.1 importer reading a 1.0.0 package treats the section as empty.
2. **Row shape** (flat rows like every other section; values `string | number | null`): `id`, `parent_id` (package-local id or null), `kind`, `name`, `pos_x/y/z`, `rot_yaw/pitch/roll`, `size_x/y/z`, `representation_json` (canonical JSON text), `asset_reference_id` (null or the `assetReferences` row id — see 3), `sort_order`, `schema_version`. The scene `revision` is **not** exported (it is local concurrency state; imported scenes start at revision 1).
3. **Asset references:** an `ASSET_MODEL` object’s `assetId` is exported through the existing `assetReferences` section (ids only, no content, no `assetVersionId`: an imported model binds to the target project’s current version of the remapped asset, matching how terrain sources behave). A missing asset on import yields the existing `ASSET_NOT_AVAILABLE` warning and the object **keeps its identity, transform and hierarchy and renders its `fallbackShape`** (this is exactly what the representation/identity separation was designed for). No import ever fails because a model file is absent.
4. **Import order:** after `places`/`routes` (no dependency) and after `assetReferences`; parents before children (the exporter writes objects parents-first, as `sceneToArray` already does); ids remapped package-local → new project ids with `parent_id` rewritten; `projectId`/`worldMapId` assigned from the target; the whole scene is validated with the shared `validateSpatialScene` before commit (cycles, parent kinds, ranges, depth, count) and a violation fails the import with the existing validation-issue path.
5. **Conflicts:** an imported map with `RENAME`/`OVERWRITE` behaves like its other sections: `OVERWRITE` replaces the scene as one unit (single transaction, revision +1), `RENAME`/`IMPORT` create a new scene. There is no per-object merge.
6. **Integrity:** `sectionHashes.spatialObjects` is added; the canonical-JSON rule is unchanged.
7. **Hierarchy-safe export of partial maps:** export is always whole-map; subtree export is out of scope.
8. **Tests the follow-up must add:** export→import round trip equality (ids remapped, transforms/hierarchy/representation equal), 1.0.0 package into a 1.1 importer (empty scene), 1.1.0 package into a 1.0 importer (refused), missing asset (warning + fallback shape), cyclic/invalid scene (rejected), cross-map reference rows (rejected), overwrite atomicity.

## 5. Why this is not implemented now

The directive forbids silently expanding or implementing B14. Implementing the export/import section would change the sealed package schema version, the validator, the exporter and the importer — a separate authorized task. CR-07 only guarantees that its model is **package-ready**: flat rows, parents-first order, canonical JSON representation, soft asset references and a fail-closed schema-version story.

## 6. Completion consequence

`portablePackageCompatibility = NOT_IMPLEMENTED` for spatial objects. Therefore **WorldMap as a whole must not be declared complete**; CR-07 is ready for acceptance only as “creative spatial editing, project-persistent, package-ready”, with the package gap listed as a required follow-up (B14 spatial section).
