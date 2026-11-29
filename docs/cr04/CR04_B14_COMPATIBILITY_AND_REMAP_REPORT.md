# CR-04 B14 — compatibility, remapping and project-lifecycle report

## 1. Backward compatibility (1.0.0)

- **Genuine legacy file.** `packages/database/src/test-fixtures/legacy-map-package-1.0.0.json` was written by the original (pre-1.1.0) exporter logic (commit `e4da673`, only the version constant pinned to its old literal) from a seeded project; its SHA-256 `96aa3bd6…f199` is pinned in `legacy-map-package-fixture.test.ts` and the file is excluded from prettier (never regenerate). It parses, passes integrity, imports into a fresh project and into the E2E app (P07). The plan says what it does **not** carry (`notCarriedByVersion`: spatial objects, terrain version history and recipes/placements, live placement, work association, asset identity), `dependencies = []`, `selfContained = null`, `workLink = null`; the copy has no scene, no history, no work link and the identity placement. Re-exporting it yields 1.1.0 (the format moves forward, never back).
- **Legacy rules unchanged.** The legacy import path keeps its exact semantics (ids matched in the target, dropped links reported as warnings). The pinned suite `map-import-export-b14.test.ts` (69 tests) still passes with every original assertion; it now renders packages in the 1.0.0 shape through the **test-only** `toLegacyPackage` helper (`test-helpers/legacy-map-package.ts`), because the exporter writes 1.1.0.
- **Version policy tests:** 1.2.0 / 2.0.0 / 0.9.0 rejected (1301); relabelled 1.1.0→1.0.0 rejected as invalid; 1.1.3 accepted (`b14-map-package.test.ts`, `b14-map-package-v11.test.ts`, service tests).

## 2. Changes to pinned tests (all additive or version-bump consequences; no assertion weakened)

| File                                                      | Change and reason                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world-map-core/src/b14-map-package.test.ts`              | the legacy fixture uses `MAP_PACKAGE_LEGACY_SCHEMA_VERSION`; "a newer minor" is now `1.2.0` (1.1.x is supported); positive checks for `1.1.0` / `1.1.3` added                                                                                                                                                                                                              |
| `database/src/services/map-import-export-b14.test.ts`     | assets seeded as real versioned assets with SHA-256 identity (the exporter pins exact identity); legacy tests use the 1.0.0 rendering; manifest test targets the exporter's `1.1.0`; CANCEL result and backup assertions extended with the new fields (the backup is a 1.1.0 package whose legacy sections equal what was replaced); `resign` hashes every present section |
| `desktop/src/main/ipc/world-map-handlers.test.ts`         | `commitImport` → `commitImportAsync`, `exportMapWithAssetBytes` in the fake; new tests (package commit refused in a read-only project, `includeAssetBytes`, `workLink` validation)                                                                                                                                                                                         |
| `ipc-contracts/src/world-map.test.ts`, `ipc-rejection.ts` | new test for `WORLD_MAP_PACKAGE_WRITE_CHANNELS`; Chinese messages for the four new codes (a registry test requires one per code)                                                                                                                                                                                                                                           |
| `desktop/.../fakeWorldMapApi.ts`                          | additive plan/result fields                                                                                                                                                                                                                                                                                                                                                |
| `cr07-spatial-lifecycle.native.test.ts`                   | header comment only (B14 packages now carry the scene)                                                                                                                                                                                                                                                                                                                     |

## 3. ID remapping and identity (tested)

- Every imported row has a new id (asserted for the version, source, recipe, placement and spatial sections in the service tests, and for all 13 legacy sections in the pinned B14 suite). Children point at the **remapped** parent (children-first packages import correctly; the exporter writes parents-first).
- Cross-project: `projectId`/`worldMapId` come from the target; objects carrying another project id in the package are structurally impossible (not serialized); the parser rejects out-of-project references.
- **Recipe identity:** after import `recipe_id` differs from the source (source ids changed) and equals the recomputed hash of the stored recipe; `parameters_id` is identical; Placement `snapshot_hash` identical; verified for same-project, cross-project, clone and project import.
- **Historical recovery (CR-02a behaviour preserved):** in the destination, `getTerrainVersionHistoricalView` of every version returns the same placement status/values, the same recipe grid/elevation/SHA, and sources `AVAILABLE` with identical hash/size; version 2 reports the _historical_ placement (not the live one); versions without a recipe stay without one (nothing invented).
- **Repeated round trips:** four consecutive export→import cycles give bit-identical object numbers, identical fingerprints and exactly 7 objects per copy (no drift, no duplicates).
- Atomicity: a DB-level failure mid-import (UNIQUE) and a failure after assets were registered both leave **no** rows/files (full-table snapshot equality); a failing OVERWRITE restores the old map completely (scene, history, link).

## 4. Project lifecycle (clone, project import, backup/restore)

`apps/desktop/src/main/ipc/cr04-b14-package-lifecycle.native.test.ts` (real databases/files): content that arrived through a 1.1.0 package (3-version terrain history, recipes, 5 objects, model asset) goes through

- **project clone** and **project export → import**: the package exported from the copy has the same structure (versions, placements, parameter ids, scene, SHA-256 list); recipe ids were rewritten and recomputed, parameter ids stable;
- **backup → restore**: the package of the restored project is byte-identical to the original's (same content hash).

`cr07-spatial-lifecycle.native.test.ts` (5) is unchanged and green. The lifecycle contributor needed no change: all package tables were already registered.

## 5. Project isolation and read-only protection

- A staged import belongs to its project (another project cannot read/commit it); unknown project rejected; the exact-match search is project-scoped.
- `hairuibo:worldmap:import-commit` is now a **write channel** (`WORLD_MAP_PACKAGE_WRITE_CHANNELS`): refused with `WORLD_MAP_READ_ONLY` (1607) in a read-only project (handler test, E2E P09); staging and export still read. The renderer disables the import control. Request shape validation covers `includeAssetBytes` and the `workLink` object.

## 6. Residual compatibility notes

- A `1.1.0` package cannot be opened by a build that only knows `1.0.x` (by design, fail-closed).
- Legacy-package **overwrite** leaves the target's scene and work link; the replaced terrain's version history is removed (it is in the returned backup).
- `replacedBackup` is returned by the IPC result; the UI shows what was replaced but does not yet offer to save the backup as a file (pre-existing UI scope).
