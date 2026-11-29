# F03 — Project Lifecycle Full Tests

- Stage: M08 Final Integration Validation, F03
- Branch: `feature/m08-f01-f08-final-validation`
- Base: `integration/m08` @ `b00b1e4` (POST-B18 React test harness fix)
- Prior checkpoints: F01 @ `15a28c0`, F02 @ `1affb7c`
- Scope: one Project from Create → Open → Close → Clone → Import-as-copy → Export →
  Backup → Restore → Relocate → Delete, across every M08-owned entity, on the **real
  migrated schema**, with foreign-key integrity, ID remap, Global/Project isolation and
  failure atomicity.

## Executive result

| Flag                              | Result                                                            |
| --------------------------------- | ----------------------------------------------------------------- |
| SPATIAL_ANCHOR_PUBLIC_CRUD_PASS   | YES (real defect found and fixed, RED → GREEN)                    |
| PROJECT_CLONE_PASS                | YES (real atomicity defect found and fixed)                       |
| PROJECT_IMPORT_COPY_PASS          | YES (already atomic; verified)                                    |
| BACKUP_RESTORE_PASS               | YES (real atomicity defect found and fixed)                       |
| RELOCATE_PASS                     | YES                                                               |
| DELETE_PASS                       | YES                                                               |
| FK_VIOLATIONS                     | 0 (`PRAGMA foreign_key_check` empty on every lifecycle end-state) |
| SOURCE_PROJECT_LEAK               | 0                                                                 |
| ORPHAN_ROWS                       | 0                                                                 |
| GLOBAL_PROJECT_ISOLATION_PASS     | YES (explicit one-time copy both directions, no auto-sync)        |
| SCENE_COPY_FIDELITY_PASS          | YES (36/36)                                                       |
| TRANSACTION_ROLLBACK_PARTIAL_DATA | 0                                                                 |

Three genuine problems were closed in F03 (none by weakening an assertion or deleting a
test):

1. **Product bug — `SpatialAnchorRepository.create` failed on the real migrated database**
   (`NOT NULL constraint failed: t_spatial_anchor.anchor_type`). Public CREATE was broken
   on production schema even though the synthetic-schema unit tests passed. Fixed with a
   minimal canonical+legacy dual-write; full CRUD now passes on real migrations.
2. **Dead test suite — `blocking-preset-service.test.ts` (27 tests) had not run for a long
   time** because it loaded the native `better-sqlite3` binary under Node (ABI mismatch,
   `NODE_MODULE_VERSION` 137 vs 127). Restored to the sql.js adapter used by every other
   database test; 27 tests are live and green again.
3. **Product bug — Project Clone and Restore swallowed lifecycle-contributor failures**
   (logged a warning and continued), which could commit a half-remapped clone / restore
   with orphan rows and leaked source ids — a direct violation of F03.7. Made failures
   fatal (matching the already-correct Import path) so the staging copy is discarded;
   added fail-fast regression tests.

A new real-schema test additionally proves `SceneEnvironmentState` and `BlockingPreset`
(+ all 7 child tables) public CRUD are correct on production migrations; no defect was
found there — `anchor_type` was the only NOT-NIL trap in the Location domain.

## F03.2 SpatialAnchorRepository.create — RED → GREEN

### Root cause (established on the real schema, not by reading code)

- Migration M08-A19 created `t_spatial_anchor` with **`anchor_type TEXT NOT NULL`** and no
  default.
- Migration M08-A22 later added the canonical **`type`** column as nullable (SQLite cannot
  relax an existing `NOT NULL`), plus canonical position/orientation/dimensions columns,
  and back-filled `type = anchor_type`.
- The repository's create mapping wrote only the canonical `type`, leaving the legacy
  `anchor_type` unset → every public `create()` failed against a real migrated project
  database with `NOT NULL constraint failed: t_spatial_anchor.anchor_type`
  (`HairuiboError REGISTRY_WRITE_FAILED`, repository-base write path).

### RED evidence

New `packages/database/src/repositories/spatial-anchor-real-schema.test.ts` runs the actual
`MigrationRunner` over `getMigrationsForScope(DATABASE_SCOPES.PROJECT)` (no synthetic
schema). Before the fix all 4 tests failed with the NOT NULL error above
(`.tmp/m08-f/f03/red-spatial.txt`).

The pre-existing synthetic-schema test had hidden the defect by declaring
`anchor_type TEXT NOT NULL DEFAULT 'PROP'`; that default does not exist in production. It
was corrected to the faithful `anchor_type TEXT NOT NULL`.

### GREEN fix (minimal, no migration rewrite, no NOT NULL relaxation)

`mapCreateInput` now writes **both** `type: input.type` and `anchor_type: input.type`.

- Reads keep `mapRow`'s `type ?? anchor_type` as the canonical authority.
- `position_json` stays canonical-only (it is nullable).
- `update()` writes the canonical `type` only; the legacy column is a create-time
  compatibility mirror, which is the smallest correct mapping given the irreversible
  historical NOT NULL. No historical migration was edited and no meaningless default was
  injected.

The same real-schema file covers CREATE round-trip (both columns equal), minimal-field
create, UPDATE, and soft DELETE: **4/4 pass**. The repository unit suite is **46/46**.

## F03.1 / F03.3 Entity & lifecycle coverage

The authoritative end-to-end lifecycle test is
`packages/location-core/src/__tests__/b18-world-map-lifecycle.test.ts`, which builds a
project on the **real production schema** and drives it through Clone, Import-as-copy,
Backup → Restore, Export, Relocate and Delete using the real Asset + Location lifecycle
contributors (exercised in both registration orders).

| Entity                                                                                                                            | Covered in lifecycle                                  | ID remapped                                       | FK verified     |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------- | --------------- |
| Project                                                                                                                           | yes                                                   | new project id                                    | yes             |
| Asset / AssetReference                                                                                                            | yes (Asset contributor)                               | yes                                               | yes             |
| Location                                                                                                                          | yes                                                   | new UUID + `project_id`                           | yes             |
| SceneEnvironmentState                                                                                                             | yes + dedicated real-schema CRUD                      | new UUID + `project_id`                           | yes             |
| SpatialAnchor                                                                                                                     | yes + dedicated real-schema CRUD                      | new UUID + `project_id`                           | yes             |
| BlockingPreset                                                                                                                    | yes + dedicated real-schema CRUD                      | new UUID                                          | yes             |
| Blocking 7 child tables (participant_slot, actor_mark, movement_path, action_axis, camera_setup, interaction_point, impact_point) | yes                                                   | `remapBlockingChildren` follows preset id         | cascade + FK    |
| WorldMap                                                                                                                          | yes (2 maps)                                          | new ids                                           | yes             |
| Terrain / TerrainEditRegion / TerrainRegionSemantics                                                                              | yes                                                   | yes                                               | yes             |
| Region                                                                                                                            | yes                                                   | yes                                               | yes             |
| Place / Landmark                                                                                                                  | yes (4 places incl. provenance + soft-deleted)        | yes, cross-domain `t_place.location_id`           | yes             |
| Route                                                                                                                             | yes (HAND / AUTO / soft-deleted)                      | yes                                               | yes             |
| Waypoint                                                                                                                          | yes (7)                                               | yes                                               | yes             |
| TransportSpeedProfile                                                                                                             | yes (2)                                               | yes                                               | yes             |
| Story scene cross-link                                                                                                            | yes                                                   | cross-domain `t_story_scene.location_id` remapped | yes             |
| Map import/export package                                                                                                         | `database/src/services/map-import-export-b14.test.ts` | all-new ids on commit                             | self-consistent |

The production remapper `location-project-lifecycle-contributor.ts` re-keys
`t_location`, `t_scene_environment_state`, `t_spatial_anchor`, `t_blocking_preset`
(new `project_id` + new UUIDs), runs `remapBlockingChildren` for the seven child tables as
the preset id changes, and rewrites cross-domain references in `t_story_scene.location_id`,
`t_place.location_id` and Location `asset_reference.target_id`.

Every lifecycle end-state asserts:

- `PRAGMA foreign_key_check` returns `[]`;
- the repository-level `verifyLocationForeignKeyIntegrity` /
  `verifyForeignKeyIntegrity` passes;
- no orphan child rows;
- no source project id / source entity id survives anywhere in the target database;
- an unaffected bystander project is byte-for-byte unchanged;
- the Global database is never touched by project lifecycle operations.

Character / Story / Screenplay / Asset project-owned rows are carried by their own
registered contributors (`character-project-lifecycle-contributor`,
`story-project-lifecycle-contributor`,
`script-project-lifecycle-contributor`,
`asset-project-lifecycle-contributor`) and are exercised by their co-located suites;
F02 proved all handlers and contributors resolve against the single shared project
session.

## F03.4 Global / Project isolation (one-time copy, no auto-sync)

- **Global → Project** (`SceneTemplateCopyService`, M08-A26,
  `scene-template-copy-service.test.ts`): new UUIDs for Location / SpatialAnchors /
  BlockingPresets with a returned `idMap`; carries architecture, dimensions/scale, base
  environment, visual traits, anchors and generic blocking. It explicitly asserts the
  Global DB is read-only during copy (§14), **no** `SceneEnvironmentState` (§15), **no**
  `StoryScene.location_id` binding (§16), **no** script references (§17), **no**
  shot/segment rows (§18), only A26-authorized tables (§19), and no physical asset copy
  (§20). §21 copies the same template into two projects and asserts the copies are
  independent and the Global source is never mutated.
- **Project → Global** (`ProjectLocationSaveService`, M08-A27,
  `project-location-save-service.test.ts`): new UUIDs for Entry/Template/Anchors/Presets
  with provenance; strips project ownership/path (§9), project-scoped asset refs (§18) and
  A26 copy provenance (§8); sanitises base environment to generic fields (§10); saving the
  same Location twice yields independent ids (§11); §12 asserts **no propagation in either
  direction after save** (the definition of "no auto-sync"); §13 Project DB is read-only;
  §14 asserts atomic rollback (`TRANSACTION_FAILED`) on mid-write failure.

Conclusion: Global ↔ Project is an explicit, one-time, provenance-tracked copy in both
directions — never a two-way or automatic sync — and no project-only identity
(Story scene / Character / Shot / Segment / SceneEnvironmentState) crosses the boundary.

## F03.5 Copy fidelity

`scene-copy-fidelity.test.ts` = **36/36 pass**, covering architecture, dimensions/scale
metadata, base environment, visual traits, anchors, blocking and reusable asset
references. (Part of the database-entry-core full count below.)

## F03.6 Foreign keys

`PRAGMA foreign_key_check` is empty at the end of Clone, Import, Restore, Relocate and
Delete in the b18 lifecycle test, and after every CRUD/remap in the new real-schema and
map-import tests. Blocking child tables use `preset_id ... REFERENCES ... ON DELETE
CASCADE`; soft-delete paths are asserted not to leave dangling active references.
**FK_VIOLATIONS = 0.**

## F03.7 Failure atomicity (transaction rollback)

| Operation                 | Failure behaviour                                                                                                                                              | Evidence                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Map import                | staging writes no formal tables; a failure mid-commit leaves no partial data (`MAP_IMPORT_FAILED`); integrity/size/tamper/cross-project rejected before commit | `map-import-export-b14.test.ts` §C/§H                   |
| Project → Global save     | transaction rollback on failure, Global DB unchanged (`TRANSACTION_FAILED`)                                                                                    | `project-location-save-service.test.ts` §14             |
| Project Import-as-copy    | contributor failure was already fatal → staging `.import-staging-*` discarded                                                                                  | `project-import-service.ts` (verified)                  |
| Project Clone (duplicate) | **was swallowing** contributor errors → now fatal; staging + target discarded                                                                                  | fix + `project-lifecycle-contributor-atomicity.test.ts` |
| Project Restore           | **was swallowing** contributor errors → now fatal; staging swap aborted, live project untouched                                                                | fix + same test                                         |

### Clone / Restore defect detail and fix

`project-duplicate-service.ts` and `project-restore-service.ts` ran their contributor
loops inside `try { ... } catch (error) { logger.warn(...) /* continue */ }`. The Location
contributor's `remapProjectReferences` calls
`verifyLocationForeignKeyIntegrity` and **throws** on a remap integrity violation; that
throw was swallowed, so the service renamed the staging copy into place and returned
success — committing a half-remapped clone with orphan children / leaked source ids.

Fix (minimal, mirrors Import; no parallel system introduced):

- extracted `private runCloneContributors(...)` which runs `contributeClone` + optional
  `remapProjectReferences` and, on any throw, logs and throws a typed `HairuiboError`
  (`PROJECT_DUPLICATE_FAILED`, with contributor name / source / new id);
- extracted `private runRestoreContributors(...)` with the same fail-fast contract
  (`PROJECT_RESTORE_FAILED`);
- both throw into the services' existing outer `catch`, which already removes the staging
  directory (and the clone target) — so no half project can be committed.

New `packages/project-core/src/project-lifecycle-contributor-atomicity.test.ts` (**4/4**)
asserts: clone aborts on copy/remap failure and does **not** invoke later contributors
(fail-fast); the happy path runs copy + remap for every contributor; a non-Hairuibo error
is wrapped in a typed `PROJECT_DUPLICATE_FAILED` naming the contributor; restore aborts and
stops on contributor failure. Under the old "warn and continue" semantics these
assertions fail.

Note (non-blocking, logged for M08-CLEAN): the orchestrators do not currently call the
optional `validateClone` / `validateImport` / `validateRestore` pre-checks; the
contributors self-verify FK integrity during remap and those failures are now fatal, which
closes the data-integrity hole. Wiring the explicit validators into the orchestration is a
defence-in-depth improvement rather than a correctness fix and is deferred to CLEAN.

## F03.8 Delete

The b18 lifecycle test deletes the World Map and then the Project and asserts all
project-owned Location-domain rows (map, terrain, places, routes, waypoints, anchors,
presets + children, scene environment states) are removed, no Global rows are affected,
and `foreign_key_check` stays empty. **DELETE_PASS = YES.**

## F03 additional real-schema verification (no defect)

`packages/database/src/services/m08-location-domain-real-schema.test.ts` (**3/3**) on the
real migrated project database:

- `SceneEnvironmentStateRepository` minimal and full-field create + update + soft delete,
  with FK integrity (the repository's `name ?? 'Env-'+sceneId` default satisfies the A21
  NOT NULL);
- `BlockingPresetService` create across all 7 child tables (exactly one row each),
  `foreign_key_check = []`, read-back via `getBlockingPresetDetail` (the child-bearing
  read path; `getBlockingPreset` intentionally returns only childless rows), stable child
  ids across update, and soft delete.

## Dead-test recovery: blocking-preset-service.test.ts (27 tests)

The database package baseline was **1251 passed / 27 failed / 15 skipped** with a single
failing file: `services/blocking-preset-service.test.ts`, whose 27 tests all crashed at
`new Database(':memory:')` because it was the only database test that imported the native
`better-sqlite3` at runtime (the shipped `.node` is `NODE_MODULE_VERSION` 137; the system
Node v22 needs 127). Every other database/database-entry test uses a type-only
`better-sqlite3` import plus the sql.js WASM adapter. The file was converted to that
standard (`initSqlJsOnce` / `createTestDatabase` / `BetterSqlite3Database`, foreign keys
on), restoring **27/27**. This is recovery of previously-masked real coverage, not a new
feature. The native Electron ABI is validated separately in F06.

## Test results after F03

| Package             | Result                                                       | Files                                                                |
| ------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------- |
| database            | **1285 passed / 0 failed / 15 skipped**                      | 41 passed / 1 skipped (native ABI integration test, deferred to F06) |
| project-core        | **204 passed / 0 failed**                                    | 12 passed (was 200; +4 atomicity)                                    |
| location-core       | **103 passed / 0 failed**                                    | 4 passed                                                             |
| database-entry-core | **1095 passed / 0 failed** (incl. scene-copy-fidelity 36/36) | 12 passed                                                            |
| story-engine        | **261 passed / 0 failed**                                    | 13 passed                                                            |

Database delta explained: baseline 1251 + 27 restored blocking-preset + 4 new
spatial-anchor real-schema + 3 new location-domain real-schema = 1285. No test was deleted
or skipped; the count increase is entirely restored + added coverage.

`tsc --noEmit` is clean for both modified packages. ESLint on every F03-changed file:
the five database files are clean; the new project-core test is clean; the two modified
project-core services retain only their **pre-existing** baseline debt
(`require`/`no-undef` lint-env false positives, one `no-useless-assignment`, five
non-null-assertion warnings) — confirmed identical (modulo shifted line numbers) by
linting the pristine HEAD versions. Zero new lint errors were introduced; these baseline
items are catalogued for F05 / M08-CLEAN and present no runtime/security/data hazard.

## Files changed in F03

Product:

- `packages/database/src/repositories/spatial-anchor-repository.ts` — create dual-writes
  canonical `type` + legacy NOT NULL `anchor_type`.
- `packages/project-core/src/project-duplicate-service.ts` — fatal clone contributors
  (`runCloneContributors`).
- `packages/project-core/src/project-restore-service.ts` — fatal restore contributors
  (`runRestoreContributors`).

Tests:

- `packages/database/src/repositories/spatial-anchor-repository.test.ts` — faithful NOT
  NULL synthetic schema; dual-write/update expectations.
- `packages/database/src/repositories/spatial-anchor-real-schema.test.ts` — **new**, 4
  tests on real migrations.
- `packages/database/src/services/blocking-preset-service.test.ts` — sql.js adapter, 27
  tests restored.
- `packages/database/src/services/m08-location-domain-real-schema.test.ts` — **new**, 3
  tests on real migrations.
- `packages/project-core/src/project-lifecycle-contributor-atomicity.test.ts` — **new**,
  4 fail-fast tests.

No historical migration was modified; no SEALED tag was touched; all temporary evidence is
under `.tmp/m08-f/f03/` (gitignored).

## F03.9 Completion

| Requirement                                                        | Status |
| ------------------------------------------------------------------ | ------ |
| SPATIAL_ANCHOR_PUBLIC_CRUD_PASS                                    | YES    |
| PROJECT_CLONE_PASS                                                 | YES    |
| PROJECT_IMPORT_COPY_PASS                                           | YES    |
| BACKUP_RESTORE_PASS                                                | YES    |
| RELOCATE_PASS                                                      | YES    |
| DELETE_PASS                                                        | YES    |
| FK_VIOLATIONS                                                      | 0      |
| SOURCE_PROJECT_LEAK                                                | 0      |
| GLOBAL_PROJECT_ISOLATION_PASS                                      | YES    |
| TRANSACTION_ROLLBACK (no half project / route / blocking / orphan) | YES    |

F03 checkpoint committed; proceeding to F04 (M02–M07 full regression).
